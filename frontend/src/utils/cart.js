export const MAX_ITEM_QUANTITY = 50;

export function addCartItem(cart, item) {
  if (!item?.itemId || item.isAvailable === false) {
    return cart;
  }

  const existing = cart.find((entry) => entry.itemId === item.itemId);
  if (existing) {
    return updateCartQuantity(cart, item.itemId, existing.quantity + 1);
  }

  return [
    ...cart,
    {
      itemId: item.itemId,
      name: item.name,
      unitPrice: Number(item.price) || 0,
      quantity: 1,
    },
  ];
}

export function updateCartQuantity(cart, itemId, nextQuantity) {
  const qty = Math.floor(Number(nextQuantity));
  if (!Number.isFinite(qty) || qty <= 0) {
    return cart.filter((entry) => entry.itemId !== itemId);
  }
  const clamped = Math.min(MAX_ITEM_QUANTITY, qty);
  return cart.map((entry) => (entry.itemId === itemId ? { ...entry, quantity: clamped } : entry));
}

export function removeCartItem(cart, itemId) {
  return cart.filter((entry) => entry.itemId !== itemId);
}

export function getCartItemCount(cart) {
  return cart.reduce((sum, entry) => sum + entry.quantity, 0);
}

// Display-only estimate; final totals are always calculated on the backend from DB records.
export function getCartSubtotal(cart) {
  const minor = cart.reduce((sum, entry) => sum + Math.round(entry.unitPrice * 100) * entry.quantity, 0);
  return Math.round(minor) / 100;
}

// Explicitly strips client-side prices/totals before calling POST /api/orders.
export function toOrderItemsPayload(cart) {
  return cart.map(({ itemId, quantity }) => ({ itemId, quantity }));
}
