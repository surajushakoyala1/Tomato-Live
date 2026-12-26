import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import { getHealthStatus } from './health.service.js';

export function createHealthController(healthCheckers = {}) {
  const checkHealth = asyncHandler(async (_req, res) => {
    const { httpStatus, payload } = await getHealthStatus(healthCheckers);

    if (httpStatus >= 500) {
      return res.status(httpStatus).json({
        success: false,
        data: payload,
      });
    }

    return sendSuccess(res, {
      statusCode: httpStatus,
      data: payload,
    });
  });

  return { checkHealth };
}
