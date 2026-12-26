import { ROLES } from '../auth/auth.constants.js';
import { ApiError } from '../../utils/ApiError.js';
import { ORDER_STATUS, PAYMENT_STATUS } from './order.constants.js';

export const ALLOWED_TRANSITIONS = Object.freeze({
  [ORDER_STATUS.PLACED]: Object.freeze([ORDER_STATUS.ACCEPTED, ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.ACCEPTED]: Object.freeze([ORDER_STATUS.READY, ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.READY]: Object.freeze([ORDER_STATUS.PICKED_UP, ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.PICKED_UP]: Object.freeze([ORDER_STATUS.DELIVERED]),
  [ORDER_STATUS.DELIVERED]: Object.freeze([]),
  [ORDER_STATUS.CANCELLED]: Object.freeze([]),
});

const TRANSITION_ALLOWED_ROLES = Object.freeze({
  [ORDER_STATUS.ACCEPTED]: Object.freeze([ROLES.RESTAURANT, ROLES.ADMIN]),
  [ORDER_STATUS.READY]: Object.freeze([ROLES.RESTAURANT, ROLES.ADMIN]),
  [ORDER_STATUS.PICKED_UP]: Object.freeze([ROLES.RIDER, ROLES.ADMIN]),
  [ORDER_STATUS.DELIVERED]: Object.freeze([ROLES.RIDER, ROLES.ADMIN]),
});

const CANCELLATION_ALLOWED_ROLES_BY_CURRENT_STATUS = Object.freeze({
  [ORDER_STATUS.PLACED]: Object.freeze([ROLES.CUSTOMER, ROLES.RESTAURANT, ROLES.ADMIN]),
  [ORDER_STATUS.ACCEPTED]: Object.freeze([ROLES.RESTAURANT, ROLES.ADMIN]),
  [ORDER_STATUS.READY]: Object.freeze([ROLES.ADMIN]),
});

export function isLegalTransition(currentStatus, nextStatus) {
  const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
  return allowed.includes(nextStatus);
}

export function getAllowedRolesForTransition(currentStatus, nextStatus) {
  if (nextStatus === ORDER_STATUS.CANCELLED) {
    return CANCELLATION_ALLOWED_ROLES_BY_CURRENT_STATUS[currentStatus] ?? [];
  }
  return TRANSITION_ALLOWED_ROLES[nextStatus] ?? [];
}

/**
 * Validates state transition legality, actor role, resource ownership, and payment precondition.
 */
export function assertCanTransitionOrder({ order, nextStatus, user, restaurant }) {
  const currentStatus = order.status;

  if (!isLegalTransition(currentStatus, nextStatus)) {
    throw ApiError.conflict(
      `Cannot transition order from ${currentStatus} to ${nextStatus}`,
      { currentStatus, nextStatus },
      'ILLEGAL_STATE_TRANSITION'
    );
  }

  const allowedRoles = getAllowedRolesForTransition(currentStatus, nextStatus);
  if (!allowedRoles.includes(user.role)) {
    throw ApiError.forbidden(
      `Role ${user.role} is not authorized to transition order from ${currentStatus} to ${nextStatus}`,
      'FORBIDDEN'
    );
  }

  // Resource-level ownership checks
  if (user.role === ROLES.CUSTOMER) {
    if (String(order.customerId) !== String(user.id)) {
      throw ApiError.forbidden('You can only cancel your own orders', 'FORBIDDEN');
    }
  }

  if (user.role === ROLES.RESTAURANT) {
    if (!restaurant || String(restaurant.ownerId) !== String(user.id)) {
      throw ApiError.forbidden(
        'You are not authorized to manage orders for this restaurant',
        'FORBIDDEN'
      );
    }
  }

  if (user.role === ROLES.RIDER) {
    if (!order.riderId || String(order.riderId) !== String(user.id)) {
      throw ApiError.forbidden('Only the assigned rider can perform this transition', 'FORBIDDEN');
    }
  }

  // Payment precondition: restaurant cannot accept an unpaid order
  if (nextStatus === ORDER_STATUS.ACCEPTED && order.paymentStatus !== PAYMENT_STATUS.PAID) {
    throw ApiError.conflict(
      'Order payment must succeed before restaurant acceptance',
      { paymentStatus: order.paymentStatus },
      'PAYMENT_REQUIRED'
    );
  }
}
