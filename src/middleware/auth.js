import { ApiError } from '../utils/ApiError.js';
import { User } from '../modules/auth/user.model.js';
import { verifyAccessToken, sanitizeUser } from '../modules/auth/auth.service.js';

function extractBearerToken(authorizationHeader) {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    return null;
  }

  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }

  return parts[1];
}

export function createAuthenticate({ UserModel = User, verifyToken = verifyAccessToken } = {}) {
  return async function authenticate(req, _res, next) {
    try {
      const token = extractBearerToken(req.headers.authorization);
      if (!token) {
        return next(ApiError.unauthorized('Unauthorized', 'UNAUTHORIZED'));
      }

      const decoded = verifyToken(token);
      if (!decoded?.sub) {
        return next(ApiError.unauthorized('Invalid token', 'INVALID_TOKEN'));
      }

      const user = await UserModel.findById(decoded.sub);
      if (!user) {
        return next(ApiError.unauthorized('Unauthorized', 'UNAUTHORIZED'));
      }

      req.user = sanitizeUser(user);
      req.auth = decoded;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export const authenticate = createAuthenticate();

export function authorize(...allowedRoles) {
  return function authorizeRoles(req, _res, next) {
    if (!req.user) {
      return next(ApiError.unauthorized('Unauthorized', 'UNAUTHORIZED'));
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(req.user.role)) {
      return next(
        ApiError.forbidden('You do not have permission to perform this action', 'FORBIDDEN')
      );
    }

    return next();
  };
}
