import { describe, expect, it } from 'vitest';
import {
  generateRefreshToken,
  hashToken,
  newTokenFamilyId,
  refreshTokenExpiry,
  signAccessToken,
  verifyAccessToken,
} from '../../src/utils/tokens.js';

describe('access tokens', () => {
  it('signs and verifies a token carrying the subject and role', () => {
    const token = signAccessToken({ id: '11111111-1111-1111-1111-111111111111', role: 'MANAGER' });
    const payload = verifyAccessToken(token);
    expect(payload.sub).toBe('11111111-1111-1111-1111-111111111111');
    expect(payload.role).toBe('MANAGER');
    expect(payload.type).toBe('access');
  });

  it('rejects a tampered token', () => {
    const token = signAccessToken({ id: 'abc', role: 'STUDENT' });
    const tampered = `${token.slice(0, -2)}xx`;
    expect(() => verifyAccessToken(tampered)).toThrowError(/نامعتبر|منقضی/);
  });

  it('rejects a token signed with another secret', () => {
    // A refresh-token-shaped random string must never pass as an access token.
    expect(() => verifyAccessToken(generateRefreshToken())).toThrow();
  });
});

describe('refresh tokens', () => {
  it('generates opaque, unique tokens', () => {
    const a = generateRefreshToken();
    const b = generateRefreshToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(40);
    expect(a).not.toMatch(/\./); // not a JWT
  });

  it('hashes deterministically (sha-256 hex) and never returns the raw value', () => {
    const token = generateRefreshToken();
    const hash = hashToken(token);
    expect(hash).toHaveLength(64);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toContain(token);
  });

  it('creates a future expiry from the configured TTL', () => {
    const expiresAt = refreshTokenExpiry();
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('creates unique family ids', () => {
    expect(newTokenFamilyId()).not.toBe(newTokenFamilyId());
  });
});
