import jwt from 'jsonwebtoken';
import { getEnv } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { ROLES } from './auth.constants.js';
import { User } from './user.model.js';
import { RiderProfile } from '../riders/riderProfile.model.js';
import { DEFAULT_RIDER_CAPACITY } from '../dispatch/dispatch.constants.js';

export function sanitizeUser(user) {
  if (!user) {
    return null;
  }

  return {
    id: (user.id ?? user._id)?.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function signAccessToken(user, options = {}) {
  const env = getEnv();
  const payload = {
    sub: (user.id ?? user._id).toString(),
    role: user.role,
    email: user.email,
  };

  return jwt.sign(payload, options.secret ?? env.JWT_SECRET, {
    expiresIn: options.expiresIn ?? env.JWT_EXPIRES_IN,
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token, options = {}) {
  const env = getEnv();

  try {
    return jwt.verify(token, options.secret ?? env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      throw ApiError.unauthorized('Token expired', 'TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid token', 'INVALID_TOKEN');
  }
}

export function createAuthService({
  UserModel = User,
  RiderProfileModel = RiderProfile,
  defaultRiderCapacity = DEFAULT_RIDER_CAPACITY,
} = {}) {
  async function register({ name, email, password, role = ROLES.CUSTOMER }) {
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await UserModel.findOne({ email: normalizedEmail });
    if (existing) {
      throw ApiError.conflict(
        'An account with this email already exists',
        null,
        'EMAIL_ALREADY_EXISTS'
      );
    }

    let user;
    try {
      user = await UserModel.create({
        name: name.trim(),
        email: normalizedEmail,
        password,
        role,
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw ApiError.conflict(
          'An account with this email already exists',
          null,
          'EMAIL_ALREADY_EXISTS'
        );
      }
      throw err;
    }

    // Ensure every newly registered RIDER has a durable RiderProfile for dispatch capacity tracking.
    if (role === ROLES.RIDER && RiderProfileModel) {
      const userId = user._id ?? user.id;
      try {
        await RiderProfileModel.findOneAndUpdate(
          { userId },
          {
            $setOnInsert: {
              userId,
              capacity: defaultRiderCapacity,
              activeOrders: 0,
              isAvailable: true,
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
      } catch (err) {
        // Roll back orphaned RIDER user if profile creation fails.
        if (typeof UserModel.findByIdAndDelete === 'function') {
          await UserModel.findByIdAndDelete(userId).catch(() => {});
        } else if (typeof UserModel.deleteOne === 'function') {
          await UserModel.deleteOne({ _id: userId }).catch(() => {});
        }
        throw err;
      }
    }

    const token = signAccessToken(user);

    return {
      user: sanitizeUser(user),
      token,
    };
  }

  async function login({ email, password }) {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await UserModel.findOne({ email: normalizedEmail }).select('+password');
    if (!user) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const token = signAccessToken(user);

    return {
      user: sanitizeUser(user),
      token,
    };
  }

  async function getCurrentUser(userId) {
    const user = await UserModel.findById(userId);
    if (!user) {
      throw ApiError.unauthorized('Unauthorized', 'UNAUTHORIZED');
    }

    return sanitizeUser(user);
  }

  return {
    register,
    login,
    getCurrentUser,
    sanitizeUser,
    signAccessToken,
    verifyAccessToken,
  };
}

export const authService = createAuthService();
