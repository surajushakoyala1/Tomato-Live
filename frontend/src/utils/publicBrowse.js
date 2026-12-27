export const POPULAR_CATEGORIES = Object.freeze([
  {
    key: 'biryani',
    label: 'Biryani',
    query: 'Biryani',
    image: '/images/rest-biryani.webp',
    alt: 'Aromatic Hyderabadi biryani in a clay handi',
  },
  {
    key: 'pizza',
    label: 'Pizza & Pasta',
    query: 'Pizza',
    image: '/images/rest-pizza.webp',
    alt: 'Wood-fired margherita pizza with fresh basil',
  },
  {
    key: 'dosa',
    label: 'South Indian',
    query: 'Dosa',
    image: '/images/rest-dosa.webp',
    alt: 'Crisp masala dosa with chutneys and sambar',
  },
  {
    key: 'asian',
    label: 'Asian & Wok',
    query: 'Wok',
    image: '/images/rest-asian.webp',
    alt: 'Freshly tossed Asian noodles and stir fry',
  },
  {
    key: 'bowls',
    label: 'Bowls & Wraps',
    query: 'Bowl',
    image: '/images/rest-bowl.webp',
    alt: 'Colorful healthy grain bowl with roasted vegetables',
  },
  {
    key: 'beverages',
    label: 'Chai & Drinks',
    query: 'Chai',
    image: '/images/food-chai.webp',
    alt: 'Warm spiced masala chai in clay cups',
  },
]);

export function sanitizeNextPath(rawPath, fallback = null) {
  if (!rawPath || typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}

export function buildRestaurantsListUrl(searchQuery = '', basePath = '/restaurants') {
  const trimmed = String(searchQuery || '').trim();
  if (!trimmed) return basePath;
  return `${basePath}?search=${encodeURIComponent(trimmed)}`;
}

export function resolveRestaurantPath(restaurantId, { isAuthenticated = false, role } = {}) {
  const id = encodeURIComponent(String(restaurantId || ''));
  if (isAuthenticated && role === 'CUSTOMER') {
    return `/customer/restaurants/${id}`;
  }
  return `/restaurants/${id}`;
}

export function resolveCheckoutAuthAction({
  isAuthenticated = false,
  role = null,
  returnPath = '/',
} = {}) {
  if (!isAuthenticated) {
    const safeReturn = sanitizeNextPath(returnPath, '/restaurants');
    return {
      allowed: false,
      reason: 'LOGIN_REQUIRED',
      loginUrl: `/login?next=${encodeURIComponent(safeReturn)}`,
      registerUrl: `/register?next=${encodeURIComponent(safeReturn)}`,
      message: 'Sign in or create a Customer account to place your order.',
    };
  }

  if (role !== 'CUSTOMER') {
    return {
      allowed: false,
      reason: 'CUSTOMER_ROLE_REQUIRED',
      loginUrl: null,
      registerUrl: null,
      message: `Signed in as ${role}. Only Customer accounts can place food orders.`,
    };
  }

  return {
    allowed: true,
    reason: null,
    loginUrl: null,
    registerUrl: null,
    message: null,
  };
}

/**
 * Extracts real available dishes from GET /api/restaurants/:id/menu responses.
 * Returns an empty array when no live menus exist (never fabricates items).
 */
export function extractPopularDishesFromMenus(menuResponses = [], limit = 6) {
  if (!Array.isArray(menuResponses) || limit <= 0) return [];
  const dishes = [];

  for (const entry of menuResponses) {
    const restaurant = entry?.restaurant;
    const menu = Array.isArray(entry?.menu) ? entry.menu : [];
    if (!restaurant?.id) continue;

    let addedForRestaurant = 0;
    for (const item of menu) {
      if (!item?.itemId || item.isAvailable === false) continue;
      dishes.push({
        itemId: item.itemId,
        name: item.name,
        price: item.price,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
      });
      addedForRestaurant += 1;
      if (dishes.length >= limit) return dishes;
      if (addedForRestaurant >= 2) break;
    }
  }

  return dishes;
}
