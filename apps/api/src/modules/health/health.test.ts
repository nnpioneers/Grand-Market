import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../../app';

describe('Grand Market API Smoke & Health Checks', () => {
  it('returns structured 404 JSON for unknown routes', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/does-not-exist');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, {
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/v1/does-not-exist does not exist',
      },
    });
  });

  it('returns 503 when PostgreSQL is unreachable (no fake ok responses)', async () => {
    const app = createApp({
      checkDatabase: async () => {
        throw new Error('DB down');
      },
    });
    const res = await request(app).get('/api/v1/health');

    assert.equal(res.status, 503);
    assert.deepEqual(res.body, {
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'PostgreSQL database connection check failed',
      },
    });
  });

  it('returns 200 ok when PostgreSQL responds', async () => {
    const app = createApp({
      checkDatabase: async () => {},
    });
    const res = await request(app).get('/api/v1/health');

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.database, 'connected');
  });
});
