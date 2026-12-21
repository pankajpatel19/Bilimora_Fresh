import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CloudinaryService } from './cloudinary.service.js';

describe('CloudinaryService', () => {
  const credentials = {
    CLOUDINARY_CLOUD_NAME: 'test-cloud',
    CLOUDINARY_API_KEY: 'test-api-key',
    CLOUDINARY_API_SECRET: 'test-api-secret',
    CLOUDINARY_UPLOAD_PRESET: 'signed-product-images',
  };

  function createService(values: Record<string, string>) {
    const config = {
      get: (key: string) => values[key],
    } as ConfigService;
    return new CloudinaryService(config);
  }

  it('returns a signed, product-scoped upload request without exposing the API secret', () => {
    const service = createService(credentials);
    const result = service.createUploadSignature(
      '00000000-0000-4000-8000-000000000001',
    );

    expect(result.uploadUrl).toBe(
      'https://api.cloudinary.com/v1_1/test-cloud/image/upload',
    );
    expect(result.api_key).toBe(credentials.CLOUDINARY_API_KEY);
    expect(result.params).toMatchObject({
      public_id: expect.stringMatching(
        /^products\/00000000-0000-4000-8000-000000000001\/[0-9a-f-]{36}$/i,
      ),
      upload_preset: credentials.CLOUDINARY_UPLOAD_PRESET,
      overwrite: false,
    });
    expect(result.signature).toMatch(/^[0-9a-f]{64}$/i);
    expect(JSON.stringify(result)).not.toContain(
      credentials.CLOUDINARY_API_SECRET,
    );
  });

  it('fails explicitly when image storage is not configured', () => {
    const service = createService({});

    expect(() =>
      service.createUploadSignature('00000000-0000-4000-8000-000000000001'),
    ).toThrow(ServiceUnavailableException);
  });
});
