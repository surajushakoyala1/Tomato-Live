import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { createAuthenticate, authorize } from '../src/middleware/auth.js';
import { createAuthService, signAccessToken } from '../src/modules/auth/auth.service.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { User, userSchema } from '../src/modules/auth/user.model.js';

const TEST_JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

function setupTestEnv() {
  process.env.PORT = '5000';
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = 'mongodb://localhost:27017/tomato-live-test';
  process.env.REDIS_URL = 'redis://localhost:6379';
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.WEBHOOK_SECRET = 'whsec_aiopen_r2_test';
  process.env.ENABLE_EVAL_ENDPOINT = 'false';
  resetEnvCache();
}

function createInMemoryUserModel() {
  const users = new Map();

  function wrapUser(record, includePassword = false) {
    if (!record) {
      return null;
    }

    const doc = {
      id: record.id,
      _id: record.id,
      name: record.name,
      email: record.email,
      role: record.role,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      async comparePassword(candidate) {
        return bcrypt.compare(candidate, record.password);
      },
    };

    if (includePassword) {
      doc.password = record.password;
    }

    return doc;
  }

  return {
    _store: users,
    findOne(query) {
      const email = query.email?.toLowerCase();
      const found = [...users.values()].find((item) => item.email === email) ?? null;

      const resultPromise = Promise.resolve(wrapUser(found, false));
      resultPromise.select = async (fields) => {
        const includePassword = typeof fields === 'string' && fields.includes('+password');
        return wrapUser(found, includePassword);
      };
      return resultPromise;
    },
    async findById(id) {
      const record = users.get(String(id)) ?? null;
      return wrapUser(record, false);
    },
    async create({ name, email, password, role = ROLES.CUSTOMER }) {
      const normalized = email.toLowerCase();
      if ([...users.values()].some((item) => item.email === normalized)) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }

      const id = new mongoose.Types.ObjectId().toString();
      const now = new Date().toISOString();
      const passwordHash = await bcrypt.hash(password, 10);
      const record = {
        id,
        name,
        email: normalized,
        password: passwordHash,
        role,
        createdAt: now,
        updatedAt: now,
      };
      users.set(id, record);
      return wrapUser(record, false);
    },
    async findByIdAndDelete(id) {
      const key = String(id);
      const record = users.get(key) ?? null;
      users.delete(key);
      return record;
    },
  };
}

function createInMemoryRiderProfileModel() {
  const profiles = new Map();

  return {
    _store: profiles,
    async findOneAndUpdate(filter, update, _options = {}) {
      const userId = String(filter.userId);
      if (!profiles.has(userId)) {
        profiles.set(userId, { ...(update.$setOnInsert ?? {}), userId });
      }
      return profiles.get(userId);
    },
  };
}

function buildTestApp({ RiderProfileModel = createInMemoryRiderProfileModel() } = {}) {
  const UserModel = createInMemoryUserModel();
  const service = createAuthService({ UserModel, RiderProfileModel });
  const authenticate = createAuthenticate({ UserModel });

  const app = createApp({
    authRouterOptions: { service, authenticate },
    customRoutes: (instance) => {
      instance.get('/api/protected/admin', authenticate, authorize(ROLES.ADMIN), (req, res) => {
        res.status(200).json({ success: true, data: { role: req.user.role } });
      });
      instance.get(
        '/api/protected/restaurant-or-admin',
        authenticate,
        authorize(ROLES.RESTAURANT, ROLES.ADMIN),
        (req, res) => {
          res.status(200).json({ success: true, data: { role: req.user.role } });
        }
      );
      instance.get('/api/protected/rider', authenticate, authorize(ROLES.RIDER), (req, res) => {
        res.status(200).json({ success: true, data: { role: req.user.role } });
      });
    },
  });

  return { app, UserModel, RiderProfileModel, service };
}

describe('Phase 2 – Authentication and Authorization', () => {
  beforeEach(() => {
    setupTestEnv();
  });

  afterEach(() => {
    resetEnvCache();
  });

  describe('User Mongoose schema', () => {
    test('defines password with select: false and strips password from toJSON', () => {
      expect(userSchema.path('password').options.select).toBe(false);
      expect(userSchema.path('role').options.enum.values).toEqual([
        'CUSTOMER',
        'RESTAURANT',
        'RIDER',
        'ADMIN',
      ]);

      const user = new User({
        name: 'Alice',
        email: 'ALICE@EXAMPLE.COM',
        password: 'plain-password-123',
      });

      const json = user.toJSON();
      expect(json.id).toBeDefined();
      expect(json._id).toBeUndefined();
      expect(json.password).toBeUndefined();
      expect(json.email).toBe('alice@example.com');
      expect(json.role).toBe('CUSTOMER');
    });
  });

  describe('POST /api/auth/register', () => {
    test('registers a new user, hashes password with bcrypt, and omits password hash', async () => {
      const { app, UserModel } = buildTestApp();

      const res = await request(app).post('/api/auth/register').send({
        name: 'Suraj Sharma',
        email: 'Suraj@Example.com',
        password: 'StrongPassword123!',
        role: 'CUSTOMER',
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user).toMatchObject({
        name: 'Suraj Sharma',
        email: 'suraj@example.com',
        role: 'CUSTOMER',
      });
      expect(res.body.data.user.password).toBeUndefined();

      const stored = UserModel._store.get(res.body.data.user.id);
      expect(stored.password).not.toBe('StrongPassword123!');
      expect(await bcrypt.compare('StrongPassword123!', stored.password)).toBe(true);

      const decoded = jwt.verify(res.body.data.token, TEST_JWT_SECRET);
      expect(decoded.sub).toBe(res.body.data.user.id);
      expect(decoded.role).toBe('CUSTOMER');
    });

    test('rejects duplicate email registration with 409', async () => {
      const { app } = buildTestApp();

      const payload = {
        name: 'Duplicate User',
        email: 'dup@example.com',
        password: 'StrongPassword123!',
      };

      const first = await request(app).post('/api/auth/register').send(payload);
      expect(first.status).toBe(201);

      const second = await request(app).post('/api/auth/register').send(payload);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({
        success: false,
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'An account with this email already exists',
      });
    });

    test('rejects self-registration as ADMIN to prevent privilege escalation', async () => {
      const { app } = buildTestApp();

      const res = await request(app).post('/api/auth/register').send({
        name: 'Bad Actor',
        email: 'admin-attempt@example.com',
        password: 'StrongPassword123!',
        role: 'ADMIN',
      });

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
    });

    test('rejects invalid registration payload with 400 VALIDATION_ERROR', async () => {
      const { app } = buildTestApp();

      const res = await request(app).post('/api/auth/register').send({
        name: 'A',
        email: 'not-an-email',
        password: 'short',
      });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.details)).toBe(true);
    });

    test('automatically creates a RiderProfile when registering a RIDER', async () => {
      const { app, RiderProfileModel } = buildTestApp();

      const res = await request(app).post('/api/auth/register').send({
        name: 'Fleet Rider',
        email: 'fleet-rider@example.com',
        password: 'StrongPassword123!',
        role: 'RIDER',
      });

      expect(res.status).toBe(201);
      const profile = RiderProfileModel._store.get(res.body.data.user.id);
      expect(profile).toMatchObject({
        userId: res.body.data.user.id,
        capacity: 2,
        activeOrders: 0,
        isAvailable: true,
      });
    });

    test('does not create a RiderProfile for CUSTOMER or RESTAURANT registration', async () => {
      const { app, RiderProfileModel } = buildTestApp();

      await request(app).post('/api/auth/register').send({
        name: 'Cust Only',
        email: 'cust-only@example.com',
        password: 'StrongPassword123!',
        role: 'CUSTOMER',
      });
      await request(app).post('/api/auth/register').send({
        name: 'Rest Only',
        email: 'rest-only@example.com',
        password: 'StrongPassword123!',
        role: 'RESTAURANT',
      });

      expect(RiderProfileModel._store.size).toBe(0);
    });

    test('rolls back newly created RIDER user if RiderProfile creation fails', async () => {
      const failingProfileModel = {
        async findOneAndUpdate() {
          throw new Error('profile write failed');
        },
      };
      const { app, UserModel } = buildTestApp({ RiderProfileModel: failingProfileModel });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Broken Rider',
        email: 'broken-rider@example.com',
        password: 'StrongPassword123!',
        role: 'RIDER',
      });

      expect(res.status).toBe(500);
      expect(UserModel._store.size).toBe(0);
    });
  });

  describe('POST /api/auth/login', () => {
    test('logs in with valid credentials and returns JWT without password', async () => {
      const { app } = buildTestApp();

      await request(app).post('/api/auth/register').send({
        name: 'Rider One',
        email: 'rider1@example.com',
        password: 'RiderPassword123!',
        role: 'RIDER',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'RIDER1@example.com',
        password: 'RiderPassword123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user).toMatchObject({
        email: 'rider1@example.com',
        role: 'RIDER',
      });
      expect(res.body.data.user.password).toBeUndefined();
    });

    test('rejects wrong password with 401 INVALID_CREDENTIALS', async () => {
      const { app } = buildTestApp();

      await request(app).post('/api/auth/register').send({
        name: 'Customer One',
        email: 'cust1@example.com',
        password: 'CorrectPassword123!',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'cust1@example.com',
        password: 'WrongPassword123!',
      });

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    });

    test('rejects unknown email with 401 INVALID_CREDENTIALS', async () => {
      const { app } = buildTestApp();

      const res = await request(app).post('/api/auth/login').send({
        email: 'missing@example.com',
        password: 'SomePassword123!',
      });

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    });
  });

  describe('GET /api/auth/me', () => {
    test('returns authenticated user profile without password', async () => {
      const { app } = buildTestApp();

      const reg = await request(app).post('/api/auth/register').send({
        name: 'Restaurant Owner',
        email: 'owner@example.com',
        password: 'OwnerPassword123!',
        role: 'RESTAURANT',
      });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${reg.body.data.token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user).toMatchObject({
        id: reg.body.data.user.id,
        name: 'Restaurant Owner',
        email: 'owner@example.com',
        role: 'RESTAURANT',
      });
      expect(res.body.data.user.password).toBeUndefined();
    });

    test('rejects missing Authorization header with 401 UNAUTHORIZED', async () => {
      const { app } = buildTestApp();

      const res = await request(app).get('/api/auth/me');

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        message: 'Unauthorized',
        code: 'UNAUTHORIZED',
      });
    });

    test('rejects malformed Authorization header with 401 UNAUTHORIZED', async () => {
      const { app } = buildTestApp();

      const res = await request(app).get('/api/auth/me').set('Authorization', 'Basic abcdef');

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        message: 'Unauthorized',
        code: 'UNAUTHORIZED',
      });
    });

    test('rejects invalid JWT token with 401 INVALID_TOKEN', async () => {
      const { app } = buildTestApp();

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not-a-real-jwt');

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        message: 'Invalid token',
        code: 'INVALID_TOKEN',
      });
    });

    test('rejects token signed with wrong secret with 401 INVALID_TOKEN', async () => {
      const { app, UserModel } = buildTestApp();

      const user = await UserModel.create({
        name: 'Token Test',
        email: 'tokentest@example.com',
        password: 'Password123!',
      });

      const badToken = signAccessToken(user, {
        secret: 'different-secret-value-at-least-32-chars',
      });

      const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${badToken}`);

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        code: 'INVALID_TOKEN',
      });
    });

    test('rejects expired JWT token with 401 TOKEN_EXPIRED', async () => {
      const { app, UserModel } = buildTestApp();

      const user = await UserModel.create({
        name: 'Expired User',
        email: 'expired@example.com',
        password: 'Password123!',
      });

      const expiredToken = jwt.sign(
        { sub: user.id, role: user.role, email: user.email },
        TEST_JWT_SECRET,
        { expiresIn: -10, algorithm: 'HS256' }
      );

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        message: 'Token expired',
        code: 'TOKEN_EXPIRED',
      });
    });
  });

  describe('Role-based access control (authorize middleware)', () => {
    test('blocks CUSTOMER from ADMIN and RIDER routes with 403 FORBIDDEN', async () => {
      const { app } = buildTestApp();

      const reg = await request(app).post('/api/auth/register').send({
        name: 'Customer RBAC',
        email: 'cust-rbac@example.com',
        password: 'Password123!',
        role: 'CUSTOMER',
      });

      const token = reg.body.data.token;

      const adminRes = await request(app)
        .get('/api/protected/admin')
        .set('Authorization', `Bearer ${token}`);
      expect(adminRes.status).toBe(403);
      expect(adminRes.body).toMatchObject({
        success: false,
        code: 'FORBIDDEN',
      });

      const riderRes = await request(app)
        .get('/api/protected/rider')
        .set('Authorization', `Bearer ${token}`);
      expect(riderRes.status).toBe(403);
      expect(riderRes.body.code).toBe('FORBIDDEN');
    });

    test('allows RESTAURANT on restaurant-or-admin route and blocks from admin-only route', async () => {
      const { app } = buildTestApp();

      const reg = await request(app).post('/api/auth/register').send({
        name: 'Kitchen RBAC',
        email: 'kitchen@example.com',
        password: 'Password123!',
        role: 'RESTAURANT',
      });

      const token = reg.body.data.token;

      const allowed = await request(app)
        .get('/api/protected/restaurant-or-admin')
        .set('Authorization', `Bearer ${token}`);
      expect(allowed.status).toBe(200);
      expect(allowed.body.data.role).toBe('RESTAURANT');

      const denied = await request(app)
        .get('/api/protected/admin')
        .set('Authorization', `Bearer ${token}`);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('FORBIDDEN');
    });

    test('allows ADMIN seeded via UserModel on ADMIN route', async () => {
      const { app, UserModel } = buildTestApp();

      const admin = await UserModel.create({
        name: 'Admin User',
        email: 'admin@example.com',
        password: 'AdminPassword123!',
        role: ROLES.ADMIN,
      });

      const adminToken = signAccessToken(admin);

      const res = await request(app)
        .get('/api/protected/admin')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.role).toBe('ADMIN');
    });

    test('returns 401 UNAUTHORIZED on protected role route without token', async () => {
      const { app } = buildTestApp();

      const res = await request(app).get('/api/protected/admin');
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        message: 'Unauthorized',
        code: 'UNAUTHORIZED',
      });
    });
  });
});
