import { BadRequestException } from '@nestjs/common';
import { normalizePhoneNumber } from './phone-number.js';

describe('normalizePhoneNumber', () => {
  it.each(['9876543210', '09876543210', '919876543210', '+919876543210'])(
    'normalizes Indian mobile input %s',
    (input) => {
      expect(normalizePhoneNumber(input)).toBe('+919876543210');
    },
  );

  it('accepts a valid international E.164 number', () => {
    expect(normalizePhoneNumber('+14155552671')).toBe('+14155552671');
  });

  it('rejects invalid numbers', () => {
    expect(() => normalizePhoneNumber('12345')).toThrow(BadRequestException);
  });
});
