import { parseEnv } from '../src/config/env.js';

const validEnv = {
  PORT: '5000',
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/tomato-live',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'super-secret-jwt-key-12345',
  JWT_EXPIRES_IN: '1d',
  WEBHOOK_SECRET: 'whsec_aiopen_r2_test',
  GEMINI_API_KEY: '',
  ENABLE_EVAL_ENDPOINT: 'false',
};

describe('Environment configuration validation', () => {
  test('parses a valid environment configuration', () => {
    const config = parseEnv(validEnv);

    expect(config.PORT).toBe(5000);
    expect(config.NODE_ENV).toBe('test');
    expect(config.MONGODB_URI).toBe(validEnv.MONGODB_URI);
    expect(config.REDIS_URL).toBe(validEnv.REDIS_URL);
    expect(config.JWT_EXPIRES_IN).toBe('1d');
    expect(config.WEBHOOK_SECRET).toBe('whsec_aiopen_r2_test');
    expect(config.ENABLE_EVAL_ENDPOINT).toBe(false);
    expect(Object.isFrozen(config)).toBe(true);
  });

  test('applies defaults for optional variables', () => {
    const config = parseEnv({
      MONGODB_URI: validEnv.MONGODB_URI,
      REDIS_URL: validEnv.REDIS_URL,
      JWT_SECRET: validEnv.JWT_SECRET,
      WEBHOOK_SECRET: validEnv.WEBHOOK_SECRET,
    });

    expect(config.PORT).toBe(5000);
    expect(config.NODE_ENV).toBe('development');
    expect(config.JWT_EXPIRES_IN).toBe('1d');
    expect(config.GEMINI_API_KEY).toBe('');
    expect(config.ENABLE_EVAL_ENDPOINT).toBe(false);
    expect(config.RUN_WORKERS_IN_PROCESS).toBe(true);
    expect(config.CORS_ORIGIN).toBe('');
  });

  test('parses RUN_WORKERS_IN_PROCESS=false and CORS_ORIGIN list', () => {
    const config = parseEnv({
      ...validEnv,
      RUN_WORKERS_IN_PROCESS: 'false',
      CORS_ORIGIN: 'https://tomato-live.vercel.app,http://localhost:5173',
    });

    expect(config.RUN_WORKERS_IN_PROCESS).toBe(false);
    expect(config.CORS_ORIGIN).toBe('https://tomato-live.vercel.app,http://localhost:5173');
  });

  test('parses ENABLE_EVAL_ENDPOINT=true as boolean true', () => {
    const config = parseEnv({
      ...validEnv,
      ENABLE_EVAL_ENDPOINT: 'true',
    });

    expect(config.ENABLE_EVAL_ENDPOINT).toBe(true);
  });

  test('rejects missing required variables', () => {
    expect(() => parseEnv({})).toThrow(/Invalid environment configuration/);
  });

  test('rejects invalid MONGODB_URI protocol', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        MONGODB_URI: 'http://localhost:27017/tomato-live',
      })
    ).toThrow(/MONGODB_URI/);
  });

  test('rejects invalid REDIS_URL protocol', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        REDIS_URL: 'http://localhost:6379',
      })
    ).toThrow(/REDIS_URL/);
  });

  test('rejects short JWT_SECRET', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        JWT_SECRET: 'too-short',
      })
    ).toThrow(/JWT_SECRET/);
  });

  test('rejects out-of-range PORT', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        PORT: '99999',
      })
    ).toThrow(/PORT/);
  });

  test('rejects invalid NODE_ENV', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        NODE_ENV: 'staging',
      })
    ).toThrow(/NODE_ENV/);
  });

  test('rejects invalid ENABLE_EVAL_ENDPOINT string', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        ENABLE_EVAL_ENDPOINT: 'yes',
      })
    ).toThrow(/ENABLE_EVAL_ENDPOINT/);
  });
});
