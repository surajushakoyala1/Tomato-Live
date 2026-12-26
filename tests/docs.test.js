import request from 'supertest';
import { createApp } from '../src/app.js';

const REQUIRED_ASSESSMENT_PATHS = [
  ['post', '/api/orders'],
  ['post', '/api/orders/{id}/status'],
  ['post', '/api/riders/{id}/location'],
  ['post', '/api/riders/{id}/offers/{offerId}/accept'],
  ['get', '/api/riders/{id}/offers'],
  ['get', '/api/orders/{id}'],
  ['get', '/api/orders/{id}/track'],
  ['post', '/api/payments/webhook'],
  ['post', '/api/support/ask'],
  ['post', '/api/eval/actors'],
];

describe('OpenAPI / Swagger Documentation', () => {
  test('serves OpenAPI 3.0.3 JSON at /docs.json containing all required assessment endpoints', async () => {
    const app = createApp();
    const res = await request(app).get('/docs.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');

    for (const [method, path] of REQUIRED_ASSESSMENT_PATHS) {
      expect(res.body.paths[path]?.[method]).toBeDefined();
    }
  });

  test('serves Swagger UI HTML at /docs/', async () => {
    const app = createApp();
    const res = await request(app).get('/docs/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });
});
