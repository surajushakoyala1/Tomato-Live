import { getMongoHealth } from '../../config/db.js';
import { getRedisHealth } from '../../config/redis.js';

export async function getHealthStatus({
  checkMongo = getMongoHealth,
  checkRedis = getRedisHealth,
} = {}) {
  const [mongodb, redis] = await Promise.all([checkMongo(), checkRedis()]);
  const isHealthy = mongodb.status === 'up' && redis.status === 'up';

  return {
    httpStatus: isHealthy ? 200 : 503,
    payload: {
      status: isHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      environment: process.env.NODE_ENV ?? 'development',
      services: {
        application: { status: 'up' },
        mongodb,
        redis,
      },
    },
  };
}
