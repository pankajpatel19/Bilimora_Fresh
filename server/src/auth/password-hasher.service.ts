import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

export const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$nqrslXk21GtEhJVast556Q$2Gx16Ci005oS0qM13UUTAFPKztunWXmv4L2uutuav2A';

@Injectable()
export class PasswordHasher {
  private readonly options: argon2.HashOptions = {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  };

  hash(password: string): Promise<string> {
    return argon2.hash(password, this.options);
  }

  verify(hash: string, password: string): Promise<boolean> {
    return argon2.verify(hash, password);
  }
}
