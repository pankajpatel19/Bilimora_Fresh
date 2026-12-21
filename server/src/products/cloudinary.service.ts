import {
  BadGatewayException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';

interface CloudinaryConfiguration {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  uploadPreset: string;
}

export interface CloudinaryImageResource {
  publicId: string;
  secureUrl: string;
  resourceType: string;
  format: string;
  bytes: number;
}

@Injectable()
export class CloudinaryService {
  private readonly configuration?: CloudinaryConfiguration;

  constructor(config: ConfigService) {
    const cloudName = config.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = config.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = config.get<string>('CLOUDINARY_API_SECRET');
    const uploadPreset = config.get<string>('CLOUDINARY_UPLOAD_PRESET');

    if (cloudName && apiKey && apiSecret && uploadPreset) {
      this.configuration = { cloudName, apiKey, apiSecret, uploadPreset };
      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
        secure: true,
        signature_algorithm: 'sha256',
      });
    }
  }

  createUploadSignature(productId: string) {
    const configuration = this.requireConfiguration();
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = `products/${productId}/${randomUUID()}`;
    const params = {
      timestamp,
      public_id: publicId,
      upload_preset: configuration.uploadPreset,
      overwrite: false,
    };

    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${configuration.cloudName}/image/upload`,
      api_key: configuration.apiKey,
      params,
      signature: cloudinary.utils.api_sign_request(
        params,
        configuration.apiSecret,
      ),
    };
  }

  async getImageResource(publicId: string): Promise<CloudinaryImageResource> {
    this.requireConfiguration();

    try {
      const resource = await cloudinary.api.resource(publicId, {
        resource_type: 'image',
        type: 'upload',
      });

      if (
        typeof resource !== 'object' ||
        resource === null ||
        typeof resource.public_id !== 'string' ||
        typeof resource.secure_url !== 'string' ||
        typeof resource.resource_type !== 'string' ||
        typeof resource.format !== 'string' ||
        typeof resource.bytes !== 'number'
      ) {
        throw new BadGatewayException(
          'Cloudinary returned an invalid image response.',
        );
      }

      return {
        publicId: resource.public_id,
        secureUrl: resource.secure_url,
        resourceType: resource.resource_type,
        format: resource.format,
        bytes: resource.bytes,
      };
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }

      const status = getProviderHttpStatus(error);
      if (status === 404) {
        throw new NotFoundException('Uploaded Cloudinary image not found.');
      }
      if (status !== undefined) {
        throw new BadGatewayException('Cloudinary image verification failed.');
      }

      throw error;
    }
  }

  async deleteImage(publicId: string): Promise<void> {
    this.requireConfiguration();

    try {
      const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        type: 'upload',
        invalidate: true,
      });

      if (
        typeof result !== 'object' ||
        result === null ||
        !['ok', 'not found'].includes(result.result)
      ) {
        throw new BadGatewayException('Cloudinary image deletion failed.');
      }
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }

      if (getProviderHttpStatus(error) !== undefined) {
        throw new BadGatewayException('Cloudinary image deletion failed.');
      }

      throw error;
    }
  }

  private requireConfiguration(): CloudinaryConfiguration {
    if (!this.configuration) {
      throw new ServiceUnavailableException(
        'Cloudinary image storage is not configured.',
      );
    }

    return this.configuration;
  }
}

function getProviderHttpStatus(error: unknown): number | undefined {
  if (
    typeof error === 'object' &&
    error !== null &&
    'http_code' in error &&
    typeof error.http_code === 'number'
  ) {
    return error.http_code;
  }

  return undefined;
}
