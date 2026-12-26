import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import { authService as defaultAuthService } from './auth.service.js';

export function createAuthController(service = defaultAuthService) {
  const register = asyncHandler(async (req, res) => {
    const result = await service.register(req.body);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'User registered successfully',
      data: result,
    });
  });

  const login = asyncHandler(async (req, res) => {
    const result = await service.login(req.body);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Login successful',
      data: result,
    });
  });

  const me = asyncHandler(async (req, res) => {
    const user = await service.getCurrentUser(req.user.id);

    return sendSuccess(res, {
      statusCode: 200,
      data: { user },
    });
  });

  return { register, login, me };
}
