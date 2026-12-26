import { asyncHandler } from '../../utils/asyncHandler.js';
import { restaurantService as defaultRestaurantService } from './restaurant.service.js';

export function createRestaurantController(service = defaultRestaurantService) {
  const listRestaurants = asyncHandler(async (req, res) => {
    const result = await service.listRestaurants({
      page: req.query.page,
      limit: req.query.limit,
      search: req.query.search,
    });

    return res.status(200).json(result);
  });

  const listOwnedRestaurants = asyncHandler(async (req, res) => {
    const result = await service.listOwnedRestaurants({
      user: req.user,
    });

    return res.status(200).json(result);
  });

  const getRestaurantMenu = asyncHandler(async (req, res) => {
    const result = await service.getRestaurantMenu({
      restaurantId: req.params.id,
      availableOnly: req.query.availableOnly,
    });

    return res.status(200).json(result);
  });

  const listRestaurantOrders = asyncHandler(async (req, res) => {
    const result = await service.listRestaurantOrders({
      restaurantId: req.params.id,
      user: req.user,
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
    });

    return res.status(200).json(result);
  });

  return {
    listRestaurants,
    listOwnedRestaurants,
    getRestaurantMenu,
    listRestaurantOrders,
  };
}
