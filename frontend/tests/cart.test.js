import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCartItem,
  getCartItemCount,
  getCartSubtotal,
  MAX_ITEM_QUANTITY,
  removeCartItem,
  toOrderItemsPayload,
  updateCartQuantity,
} from '../src/utils/cart.js';

const biryani = { itemId: 'dsh_biryani', name: 'Hyderabadi Biryani', price: 299, isAvailable: true };
const chai = { itemId: 'dsh_chai', name: 'Irani Chai', price: 45, isAvailable: true };
const soldOut = { itemId: 'dsh_haleem', name: 'Shahi Haleem', price: 250, isAvailable: false };

test('addCartItem adds available items, increments duplicates, and ignores unavailable items', () => {
  let cart = [];
  cart = addCartItem(cart, soldOut);
  assert.equal(cart.length, 0);

  cart = addCartItem(cart, biryani);
  cart = addCartItem(cart, biryani);
  cart = addCartItem(cart, chai);

  assert.equal(cart.length, 2);
  assert.equal(getCartItemCount(cart), 3);
  assert.equal(getCartSubtotal(cart), 643); // 299*2 + 45
});

test('updateCartQuantity clamps to MAX_ITEM_QUANTITY and removes items at 0 or below', () => {
  let cart = addCartItem([], biryani);
  cart = updateCartQuantity(cart, biryani.itemId, 999);
  assert.equal(cart[0].quantity, MAX_ITEM_QUANTITY);

  cart = updateCartQuantity(cart, biryani.itemId, 0);
  assert.equal(cart.length, 0);
});

test('removeCartItem removes only the matching line item', () => {
  let cart = addCartItem(addCartItem([], biryani), chai);
  cart = removeCartItem(cart, biryani.itemId);
  assert.deepEqual(
    cart.map((i) => i.itemId),
    ['dsh_chai']
  );
});

test('toOrderItemsPayload sends only itemId and quantity (never client prices or totals)', () => {
  const cart = addCartItem(addCartItem([], biryani), chai);
  const payload = toOrderItemsPayload(cart);
  assert.deepEqual(payload, [
    { itemId: 'dsh_biryani', quantity: 1 },
    { itemId: 'dsh_chai', quantity: 1 },
  ]);
  for (const item of payload) {
    assert.equal('price' in item, false);
    assert.equal('unitPrice' in item, false);
    assert.equal('total' in item, false);
  }
});
