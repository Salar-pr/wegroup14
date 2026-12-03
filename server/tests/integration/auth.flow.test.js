/**
 * End-to-end authentication flow against a real PostgreSQL test database.
 *
 * Covers: login, mustChangePassword gate, password change, access-token
 * invalidation, refresh rotation, reuse detection, logout and cookie hygiene.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  createFixtures,
  hasTestDatabase,
  migrateTestDatabase,
  prisma,
  resetDatabase,
} from '../helpers/db.js';
import { createApp } from '../../src/app.js';
import { authenticate, requirePasswordChanged } from '../../src/middlewares/authenticate.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { asyncHandler } from '../../src/utils/asyncHandler.js';
import { sendSuccess } from '../../src/utils/response.js';

const describeDb = hasTestDatabase ? describe : describe.skip;

const MANAGER_NATIONAL_ID = '0010000001';
const NEW_PASSWORD = 'Manager1404';

/** Extracts the refresh cookie's raw value from a set-cookie header. */
function readRefreshCookie(response) {
  const cookies = response.headers['set-cookie'] ?? [];
  const raw = cookies.find((cookie) => cookie.startsWith('sm_refresh_token='));
  return raw ? raw.split(';')[0].split('=')[1] : null;
}

describeDb('auth flow (integration)', () => {
  let app;
  let protectedApp;
  let accessToken;
  let loginRefreshCookie;
  let preChangeAccessToken;

  beforeAll(async () => {
    migrateTestDatabase();
    await resetDatabase();
    await createFixtures();

    app = await createApp();

    // A throwaway app that mounts a route guarded by the *shared* middleware,
    // mirroring how Task 02/03 routers must protect their endpoints.
    protectedApp = express();
    protectedApp.use(express.json());
    protectedApp.get(
      '/protected',
      authenticate,
      requirePasswordChanged,
      asyncHandler(async (req, res) => sendSuccess(res, { ok: true, role: req.auth.role })),
    );
    protectedApp.use(errorHandler);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('rejects unknown national IDs without revealing whether the account exists', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ nationalId: '0099999999', password: '0099999999' });

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects a wrong password with the same generic error', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ nationalId: MANAGER_NATIONAL_ID, password: 'wrong-password-1' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('validates the request body with Zod (422 + field paths)', async () => {
    const response = await request(app).post('/api/auth/login').send({ nationalId: '12' });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.map((detail) => detail.path)).toContain('body.nationalId');
  });

  it('logs in with the initial password (= national ID) and sets an HttpOnly refresh cookie', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ nationalId: MANAGER_NATIONAL_ID, password: MANAGER_NATIONAL_ID });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.accessToken).toBeTypeOf('string');
    expect(response.body.data.mustChangePassword).toBe(true);

    const setCookie = response.headers['set-cookie'].join(';');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('sm_refresh_token=');
    // The raw refresh token must never be present in the JSON body.
    expect(JSON.stringify(response.body)).not.toContain('refreshToken');

    accessToken = response.body.data.accessToken;
    preChangeAccessToken = response.body.data.accessToken;
    loginRefreshCookie = readRefreshCookie(response);
    expect(loginRefreshCookie).toBeTruthy();
  });

  it('never returns password hashes or tokens from /me', async () => {
    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.user.role).toBe('MANAGER');
    expect(response.body.data.user).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(response.body)).not.toMatch(/\$2[aby]\$/);
  });

  it('blocks protected endpoints while a password change is pending', async () => {
    const response = await request(protectedApp)
      .get('/protected')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('rejects weak or mismatched current passwords', async () => {
    const weak = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: MANAGER_NATIONAL_ID, newPassword: 'short1' });
    expect(weak.status).toBe(422);

    const wrongCurrent = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: 'not-my-password', newPassword: NEW_PASSWORD });
    expect(wrongCurrent.status).toBe(403);
  });

  it('changes the password, clears mustChangePassword and issues a new session', async () => {
    const response = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: MANAGER_NATIONAL_ID, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body.data.mustChangePassword).toBe(false);
    expect(response.body.data.accessToken).toBeTypeOf('string');

    accessToken = response.body.data.accessToken;
  });

  it('invalidates access tokens and refresh tokens issued before the password change', async () => {
    // The access token minted at login must stop working immediately.
    const stale = await request(protectedApp)
      .get('/protected')
      .set('Authorization', `Bearer ${preChangeAccessToken}`);
    expect(stale.status).toBe(401);
    expect(stale.body.error.code).toBe('TOKEN_EXPIRED');

    // The login-time refresh token was revoked by the password change, so
    // presenting it is treated as reuse and the whole family stays revoked.
    const refreshWithOldCookie = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `sm_refresh_token=${loginRefreshCookie}`);
    expect(refreshWithOldCookie.status).toBe(401);
    expect(['REFRESH_TOKEN_INVALID', 'REFRESH_TOKEN_REUSED']).toContain(
      refreshWithOldCookie.body.error.code,
    );
  });

  it('unlocks protected endpoints once the password has been changed', async () => {
    const response = await request(protectedApp)
      .get('/protected')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(response.status).toBe(200);
    expect(response.body.data.role).toBe('MANAGER');
  });

  it('rotates the refresh token and detects reuse of the old one', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ nationalId: MANAGER_NATIONAL_ID, password: NEW_PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.data.mustChangePassword).toBe(false);

    const firstCookie = readRefreshCookie(login);

    const rotated = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `sm_refresh_token=${firstCookie}`);
    expect(rotated.status).toBe(200);
    const secondCookie = readRefreshCookie(rotated);
    expect(secondCookie).not.toBe(firstCookie);
    expect(rotated.body.data.accessToken).toBeTypeOf('string');

    // Replaying the consumed token revokes the whole family.
    const replay = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `sm_refresh_token=${firstCookie}`);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // …and the token rotated from it is dead too.
    const afterReuse = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `sm_refresh_token=${secondCookie}`);
    expect(afterReuse.status).toBe(401);

    const familyRevoked = await prisma.refreshToken.count({
      where: { familyId: (await prisma.refreshToken.findFirst({ orderBy: { createdAt: 'desc' } })).familyId, revokedAt: null },
    });
    expect(familyRevoked).toBe(0);
  });

  it('logs out, clears the cookie and revokes the session', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ nationalId: MANAGER_NATIONAL_ID, password: NEW_PASSWORD });
    const cookie = readRefreshCookie(login);

    const logout = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `sm_refresh_token=${cookie}`)
      .set('Authorization', `Bearer ${login.body.data.accessToken}`);

    expect(logout.status).toBe(200);
    expect(logout.body.data.loggedOut).toBe(true);
    const clearedCookie = logout.headers['set-cookie'].join(';');
    expect(clearedCookie).toMatch(/sm_refresh_token=;|Expires=Thu, 01 Jan 1970/);

    const refreshAfterLogout = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `sm_refresh_token=${cookie}`);
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('rejects requests without a bearer token', async () => {
    const response = await request(app).get('/api/auth/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });
});

describeDb('health endpoints', () => {
  let app;
  beforeAll(async () => {
    app = await createApp();
  });

  it('reports liveness and readiness', async () => {
    const live = await request(app).get('/api/health');
    expect(live.status).toBe(200);
    expect(live.body.data.status).toBe('ok');

    const ready = await request(app).get('/api/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.database).toBe('connected');
  });

  it('returns the shared 404 envelope for unknown routes', async () => {
    const response = await request(app).get('/api/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
  });
});
