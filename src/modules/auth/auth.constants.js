export const ROLES = Object.freeze({
  CUSTOMER: 'CUSTOMER',
  RESTAURANT: 'RESTAURANT',
  RIDER: 'RIDER',
  ADMIN: 'ADMIN',
});

export const ROLE_VALUES = Object.freeze(Object.values(ROLES));

// Public self-registration excludes ADMIN to prevent privilege escalation.
export const SELF_REGISTER_ROLE_VALUES = Object.freeze([
  ROLES.CUSTOMER,
  ROLES.RESTAURANT,
  ROLES.RIDER,
]);

export const BCRYPT_SALT_ROUNDS = 10;
