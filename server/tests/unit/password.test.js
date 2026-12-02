import { describe, expect, it } from 'vitest';
import {
  assertPasswordPolicy,
  hashPassword,
  truncateForBcrypt,
  verifyPassword,
} from '../../src/utils/password.js';

describe('password hashing', () => {
  it('hashes to bcrypt and verifies correctly', async () => {
    const hash = await hashPassword('Secret12345');
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(hash).not.toContain('Secret12345');
    await expect(verifyPassword('Secret12345', hash)).resolves.toBe(true);
    await expect(verifyPassword('Secret12346', hash)).resolves.toBe(false);
  });

  it('returns false (never throws) for malformed hashes', async () => {
    await expect(verifyPassword('x', 'not-a-hash')).resolves.toBe(false);
    await expect(verifyPassword('x', undefined)).resolves.toBe(false);
  });

  it('truncates to bcrypt’s 72-byte limit', () => {
    const long = 'a'.repeat(100);
    expect(Buffer.byteLength(truncateForBcrypt(long), 'utf8')).toBeLessThanOrEqual(72);
  });
});

describe('password policy', () => {
  const valid = 'Student1404';

  it('accepts a compliant password', () => {
    expect(assertPasswordPolicy(valid)).toBe(true);
  });

  it.each([
    ['too short', 'Ab1'],
    ['no digit', 'OnlyLetters'],
    ['no letter', '12345678'],
  ])('rejects %s', (_label, password) => {
    expect(() => assertPasswordPolicy(password)).toThrowError(/گذرواژه/);
  });

  it('rejects a password equal to the national ID', () => {
    let thrown;
    try {
      assertPasswordPolicy('0010000001', { nationalId: '0010000001' });
    } catch (error) {
      thrown = error;
    }
    expect(thrown.code).toBe('PASSWORD_POLICY_VIOLATION');
    expect(thrown.details.join(' ')).toMatch(/شناسه ملی/);
  });
});
