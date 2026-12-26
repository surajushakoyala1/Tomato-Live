import { ApiError } from '../../utils/ApiError.js';
import { ROLES } from '../auth/auth.constants.js';
import { User } from '../auth/user.model.js';
import { Order } from '../orders/order.model.js';
import { ORDER_STATUS_VALUES } from '../orders/order.constants.js';
import { Restaurant } from './restaurant.model.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeLocation(location) {
  if (!location || !Array.isArray(location.coordinates) || location.coordinates.length !== 2) {
    return null;
  }
  const [lng, lat] = location.coordinates;
  return { lat, lng };
}

export function serializeRestaurantSummary(doc) {
  const menu = Array.isArray(doc.menu) ? doc.menu : [];
  const availableItemCount = menu.filter((item) => item.isAvailable !== false).length;

  return {
    id: (doc.id ?? doc._id)?.toString(),
    name: doc.name,
    isActive: doc.isActive !== false,
    location: serializeLocation(doc.location),
    menuItemCount: menu.length,
    availableItemCount,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function serializeMenuItem(item) {
  return {
    itemId: item.itemId,
    name: item.name,
    price: item.price,
    isAvailable: item.isAvailable !== false,
  };
}

function serializeRestaurantOrder(order, customerMap) {
  const customerId = order.customerId ? String(order.customerId) : null;
  const customerDoc = customerId ? customerMap.get(customerId) : null;

  return {
    id: (order.id ?? order._id)?.toString(),
    restaurantId: order.restaurantId ? String(order.restaurantId) : null,
    status: order.status,
    paymentStatus: order.paymentStatus,
    total: order.total,
    riderId: order.riderId ? String(order.riderId) : null,
    items: (order.items ?? []).map((item) => ({
      itemId: item.itemId,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      subtotal: item.subtotal,
    })),
    // Expose only minimal non-sensitive customer context (never email or credentials).
    customer: customerId
      ? {
          id: customerId,
          name: customerDoc?.name ?? null,
        }
      : null,
    deliveryLocation: order.deliveryLocation
      ? {
          lat: order.deliveryLocation.lat,
          lng: order.deliveryLocation.lng,
          ...(order.deliveryLocation.address ? { address: order.deliveryLocation.address } : {}),
        }
      : null,
    ...(order.cancelledAt ? { cancelledAt: order.cancelledAt } : {}),
    ...(order.cancellationReason ? { cancellationReason: order.cancellationReason } : {}),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export function createRestaurantService({
  RestaurantModel = Restaurant,
  OrderModel = Order,
  UserModel = User,
} = {}) {
  async function listRestaurants({ page = 1, limit = 12, search } = {}) {
    const filter = { isActive: true };

    if (search && search.trim()) {
      filter.name = { $regex: escapeRegex(search.trim()), $options: 'i' };
    }

    const skip = (page - 1) * limit;

    const [docs, total] = await Promise.all([
      RestaurantModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
      RestaurantModel.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      restaurants: docs.map(serializeRestaurantSummary),
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  async function listOwnedRestaurants({ user } = {}) {
    const filter = user.role === ROLES.ADMIN ? {} : { ownerId: user.id };
    const docs = await RestaurantModel.find(filter).sort({ createdAt: -1, _id: -1 }).limit(100);

    return {
      restaurants: docs.map(serializeRestaurantSummary),
    };
  }

  async function getRestaurantMenu({ restaurantId, availableOnly = false } = {}) {
    const restaurant = await RestaurantModel.findById(restaurantId);

    if (!restaurant || restaurant.isActive === false) {
      throw ApiError.notFound('Restaurant not found or inactive', 'RESTAURANT_NOT_FOUND');
    }

    const rawMenu = Array.isArray(restaurant.menu) ? restaurant.menu : [];
    const filteredMenu = availableOnly
      ? rawMenu.filter((item) => item.isAvailable !== false)
      : rawMenu;

    return {
      restaurant: {
        id: (restaurant.id ?? restaurant._id)?.toString(),
        name: restaurant.name,
        isActive: restaurant.isActive !== false,
        location: serializeLocation(restaurant.location),
      },
      menu: filteredMenu.map(serializeMenuItem),
    };
  }

  async function listRestaurantOrders({ restaurantId, user, page = 1, limit = 20, status } = {}) {
    const restaurant = await RestaurantModel.findById(restaurantId);

    if (!restaurant) {
      throw ApiError.notFound('Restaurant not found', 'RESTAURANT_NOT_FOUND');
    }

    // Strict ownership enforcement: only owning RESTAURANT user or ADMIN may access feed.
    if (user.role === ROLES.RESTAURANT) {
      if (String(restaurant.ownerId) !== String(user.id)) {
        throw ApiError.forbidden(
          'You are not authorized to view orders for this restaurant',
          'FORBIDDEN'
        );
      }
    } else if (user.role !== ROLES.ADMIN) {
      throw ApiError.forbidden(
        'Only restaurant owners or admins can access restaurant orders',
        'FORBIDDEN'
      );
    }

    const restObjectId = restaurant._id ?? restaurant.id;
    const baseFilter = { restaurantId: restObjectId };
    const queryFilter = status ? { ...baseFilter, status } : baseFilter;
    const skip = (page - 1) * limit;

    const [orders, total, ...statusCounts] = await Promise.all([
      OrderModel.find(queryFilter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
      OrderModel.countDocuments(queryFilter),
      ...ORDER_STATUS_VALUES.map((s) => OrderModel.countDocuments({ ...baseFilter, status: s })),
    ]);

    const counts = {};
    ORDER_STATUS_VALUES.forEach((s, index) => {
      counts[s] = statusCounts[index] ?? 0;
    });

    // Fetch minimal customer display names without exposing email/password/secrets.
    const uniqueCustomerIds = [
      ...new Set(orders.map((o) => (o.customerId ? String(o.customerId) : null)).filter(Boolean)),
    ];
    const customerMap = new Map();
    if (uniqueCustomerIds.length > 0 && typeof UserModel.find === 'function') {
      const customers = await UserModel.find({ _id: { $in: uniqueCustomerIds } }).select('name');
      for (const customer of customers) {
        customerMap.set((customer.id ?? customer._id)?.toString(), customer);
      }
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      restaurant: {
        id: (restaurant.id ?? restaurant._id)?.toString(),
        name: restaurant.name,
        isActive: restaurant.isActive !== false,
      },
      orders: orders.map((order) => serializeRestaurantOrder(order, customerMap)),
      counts,
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  return {
    listRestaurants,
    listOwnedRestaurants,
    getRestaurantMenu,
    listRestaurantOrders,
  };
}

export const restaurantService = createRestaurantService();
