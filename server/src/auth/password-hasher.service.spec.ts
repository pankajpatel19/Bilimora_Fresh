import { argon2id } from 'argon2';
import { PasswordHasher } from './password-hasher.service.js';

describe('PasswordHasher', () => {
  it('hashes with Argon2id and verifies only the matching password', async () => {
    const hasher = new PasswordHasher();
    const hash = await hasher.hash('a-long-customer-password');

    expect(hash).toContain('$argon2id$');
    await expect(hasher.verify(hash, 'a-long-customer-password')).resolves.toBe(
      true,
    );
    await expect(hasher.verify(hash, 'wrong-password')).resolves.toBe(false);
    expect(argon2id).toBe(2);
  });
});
