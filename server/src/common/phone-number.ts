import { BadRequestException } from '@nestjs/common';

export function normalizePhoneNumber(value: string): string {
  const compact = value.replace(/[\s()-]/g, '');
  const indianMobile = compact.match(/^(?:\+?91)?([6-9]\d{9})$/);
  const withTrunkPrefix = compact.match(/^0([6-9]\d{9})$/);

  if (indianMobile) {
    return `+91${indianMobile[1]}`;
  }
  if (withTrunkPrefix) {
    return `+91${withTrunkPrefix[1]}`;
  }
  if (/^\+[1-9]\d{7,14}$/.test(compact)) {
    return compact;
  }

  throw new BadRequestException(
    'Enter a valid phone number, including its country code when outside India.',
  );
}
