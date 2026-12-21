import 'dotenv/config';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { z } from 'zod';
import { PrismaClient } from '../generated/prisma/client.js';
import { normalizePhoneNumber } from '../common/phone-number.js';

const connectionString = process.env.DATABASE_URL;
const name = process.env.ADMIN_NAME?.trim();
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const phoneInput = process.env.ADMIN_PHONE;
const password = process.env.ADMIN_PASSWORD;
const emailIsValid = z.string().email().max(254).safeParse(email).success;

if (
  !connectionString ||
  !name ||
  name.length > 120 ||
  !email ||
  !emailIsValid ||
  !phoneInput ||
  !password
) {
  console.error(
    'Set DATABASE_URL, ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE, and ADMIN_PASSWORD in the local environment.',
  );
  process.exitCode = 1;
} else if (password.length < 12 || password.length > 128) {
  console.error('ADMIN_PASSWORD must be between 12 and 128 characters.');
  process.exitCode = 1;
} else {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });

    await prisma.user.create({
      data: {
        name,
        email,
        phone: normalizePhoneNumber(phoneInput),
        passwordHash,
        role: 'ADMIN',
      },
      select: { id: true },
    });

    console.log('Administrator account created.');
  } catch (error: unknown) {
    console.error(
      'Administrator provisioning failed. Check the database connection, input values, and whether the email or phone is already registered. Credential values were not logged.',
    );
    console.error(
      error instanceof Error ? error.name : 'Unknown provisioning error',
    );
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
