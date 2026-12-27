import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRestaurantsListUrl,
  extractPopularDishesFromMenus,
  POPULAR_CATEGORIES,
  resolveCheckoutAuthAction,
  resolveRestaurantPath,
  sanitizeNextPath,
} from '../src/utils/publicBrowse.js';

test('POPULAR_CATEGORIES contains 6 valid local WebP cuisine categories', () => {
  assert.equal(POPULAR_CATEGORIES.length, 6);
  for (const cat of POPULAR_CATEGORIES) {
    assert.ok(cat.label);
    assert.ok(cat.query);
    assert.match(cat.image, /^\/images\/.+\.webp$/);
  }
});

test('sanitizeNextPath permits only safe relative same-origin paths', () => {
  assert.equal(sanitizeNextPath('/restaurants/abc123'), '/restaurants/abc123');
  assert.equal(sanitizeNextPath('/customer/restaurants/1?tab=menu'), '/customer/restaurants/1?tab=menu');
  assert.equal(sanitizeNextPath('https://evil.example/phish', '/customer'), '/customer');
  assert.equal(sanitizeNextPath('//evil.example/phish', '/customer'), '/customer');
  assert.equal(sanitizeNextPath('/\\evil.example', null), null);
  assert.equal(sanitizeNextPath('', '/'), '/');
});

test('buildRestaurantsListUrl safely encodes search query', () => {
  assert.equal(buildRestaurantsListUrl(''), '/restaurants');
  assert.equal(buildRestaurantsListUrl('   '), '/restaurants');
  assert.equal(buildRestaurantsListUrl('Biryani House'), '/restaurants?search=Biryani%20House');
  assert.equal(
    buildRestaurantsListUrl('Dosa', '/customer/restaurants'),
    '/customer/restaurants?search=Dosa'
  );
});

test('resolveRestaurantPath keeps public browsing for guests and customer route for signed-in customers', () => {
  assert.equal(resolveRestaurantPath('r1', { isAuthenticated: false }), '/restaurants/r1');
  assert.equal(
    resolveRestaurantPath('r1', { isAuthenticated: true, role: 'RESTAURANT' }),
    '/restaurants/r1'
  );
  assert.equal(
    resolveRestaurantPath('r1', { isAuthenticated: true, role: 'CUSTOMER' }),
    '/customer/restaurants/r1'
  );
});

test('resolveCheckoutAuthAction enforces authentication and CUSTOMER role for checkout', () => {
  const guest = resolveCheckoutAuthAction({
    isAuthenticated: false,
    returnPath: '/customer/restaurants/abc',
  });
  assert.equal(guest.allowed, false);
  assert.equal(guest.reason, 'LOGIN_REQUIRED');
  assert.equal(guest.loginUrl, '/login?next=%2Fcustomer%2Frestaurants%2Fabc');
  assert.equal(guest.registerUrl, '/register?next=%2Fcustomer%2Frestaurants%2Fabc');

  const rider = resolveCheckoutAuthAction({ isAuthenticated: true, role: 'RIDER' });
  assert.equal(rider.allowed, false);
  assert.equal(rider.reason, 'CUSTOMER_ROLE_REQUIRED');

  const customer = resolveCheckoutAuthAction({ isAuthenticated: true, role: 'CUSTOMER' });
  assert.equal(customer.allowed, true);
  assert.equal(customer.reason, null);
});

test('extractPopularDishesFromMenus returns only real available dishes and respects limit', () => {
  assert.deepEqual(extractPopularDishesFromMenus([]), []);

  const dishes = extractPopularDishesFromMenus(
    [
      {
        restaurant: { id: 'r1', name: 'Deccan Spice' },
        menu: [
          { itemId: 'i1', name: 'Chicken Biryani', price: 299, isAvailable: true },
          { itemId: 'i2', name: 'Sold Out Haleem', price: 320, isAvailable: false },
          { itemId: 'i3', name: 'Mutton Biryani', price: 399, isAvailable: true },
          { itemId: 'i4', name: 'Extra Dish', price: 150, isAvailable: true },
        ],
      },
      {
        restaurant: { id: 'r2', name: 'Udupi Kitchen' },
        menu: [{ itemId: 'u1', name: 'Masala Dosa', price: 120, isAvailable: true }],
      },
    ],
    4
  );

  assert.equal(dishes.length, 3);
  assert.deepEqual(
    dishes.map((d) => d.name),
    ['Chicken Biryani', 'Mutton Biryani', 'Masala Dosa']
  );
  assert.equal(dishes[0].restaurantId, 'r1');
  assert.equal(dishes[2].restaurantName, 'Udupi Kitchen');
});
