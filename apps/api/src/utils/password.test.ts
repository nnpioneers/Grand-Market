import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hashPassword, verifyDummyPassword, verifyPassword } from './password';

describe('Argon2id password hashing utility', () => {
  it('hashes with Argon2id PHC format and verifies matching passwords', async () => {
    const hash = await hashPassword('GrandMarket#2026');
    assert.ok(hash.startsWith('$argon2id$v=19$m=65536,t=3,p=1$'));

    const valid = await verifyPassword(hash, 'GrandMarket#2026');
    assert.equal(valid, true);

    const invalid = await verifyPassword(hash, 'WrongPassword123');
    assert.equal(invalid, false);
  });

  it('rejects malformed hashes and completes dummy timing check cleanly', async () => {
    assert.equal(await verifyPassword('not-a-valid-hash', 'Password123'), false);
    await verifyDummyPassword('Password123');
  });
});
