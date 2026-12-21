import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  adminProductListSchema,
  createProductImageSchema,
  createProductSchema,
  publicProductListSchema,
  updateProductImageSchema,
  updateProductSchema,
} from './products.schemas.js';
import type {
  AdminProductListQuery,
  CreateProductImageInput,
  CreateProductInput,
  PublicProductListQuery,
  UpdateProductImageInput,
  UpdateProductInput,
} from './products.schemas.js';
import { ProductsService } from './products.service.js';

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get('admin')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'List products for administrators' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['ACTIVE', 'UNAVAILABLE', 'ARCHIVED'],
  })
  @ApiOkResponse({ description: 'Paginated product list including stock.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  listForAdmin(
    @Query(new ZodValidationPipe(adminProductListSchema))
    query: AdminProductListQuery,
  ) {
    return this.products.listForAdmin(query);
  }

  @Get('admin/:id')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get product details for administrators' })
  @ApiOkResponse({ description: 'Product details including stock.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  @ApiNotFoundResponse({ description: 'Product not found.' })
  findForAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.findForAdminById(id);
  }

  @Get()
  @Public()
  @ApiOperation({ summary: 'List active and unavailable products' })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'One-based page number; defaults to 1.',
  })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    type: Number,
    description: 'Page size from 1 to 100; defaults to 20.',
  })
  @ApiOkResponse({
    description:
      'Paginated products in active categories. Stock quantities are not exposed.',
  })
  listPublic(
    @Query(new ZodValidationPipe(publicProductListSchema))
    query: PublicProductListQuery,
  ) {
    return this.products.listPublic(query);
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'Get a public product by ID' })
  @ApiOkResponse({ description: 'Product details without stock quantity.' })
  @ApiNotFoundResponse({ description: 'Product not found.' })
  findPublic(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.findPublicById(id);
  }

  @Post()
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Create a product',
    description:
      'Products start with zero stock; stock is managed by the Inventory module.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'categoryId', 'unit', 'unitPrice'],
      properties: {
        name: { type: 'string', maxLength: 160 },
        description: { type: 'string', maxLength: 5000, nullable: true },
        categoryId: { type: 'string', format: 'uuid' },
        unit: {
          type: 'string',
          enum: ['KILOGRAM', 'GRAM', 'PIECE', 'BUNCH'],
        },
        unitPrice: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,7})(?:\\.\\d{1,2})?$',
          example: '35.00',
        },
      },
    },
  })
  @ApiCreatedResponse({ description: 'Product created.' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiNotFoundResponse({ description: 'Active category not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  create(
    @Body(new ZodValidationPipe(createProductSchema))
    body: CreateProductInput,
  ) {
    return this.products.create(body);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Update or change a product status' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      minProperties: 1,
      properties: {
        name: { type: 'string', maxLength: 160 },
        description: { type: 'string', maxLength: 5000, nullable: true },
        categoryId: { type: 'string', format: 'uuid' },
        unit: {
          type: 'string',
          enum: ['KILOGRAM', 'GRAM', 'PIECE', 'BUNCH'],
        },
        unitPrice: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,7})(?:\\.\\d{1,2})?$',
        },
        status: {
          type: 'string',
          enum: ['ACTIVE', 'UNAVAILABLE', 'ARCHIVED'],
        },
      },
    },
  })
  @ApiOkResponse({ description: 'Product updated.' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiNotFoundResponse({ description: 'Product or active category not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateProductSchema))
    body: UpdateProductInput,
  ) {
    return this.products.update(id, body);
  }

  @Post(':id/images/upload-signature')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Create short-lived parameters for a signed image upload',
  })
  @ApiCreatedResponse({
    description:
      'Signed upload parameters. The API secret is never returned; upload the image directly to the returned Cloudinary URL.',
  })
  @ApiNotFoundResponse({ description: 'Product not found.' })
  @ApiServiceUnavailableResponse({
    description: 'Cloudinary image storage is not configured.',
  })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  createImageUploadSignature(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.createImageUploadSignature(id);
  }

  @Post(':id/images')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Verify an uploaded Cloudinary image and attach it to a product',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['publicId'],
      properties: {
        publicId: { type: 'string', maxLength: 255 },
        altText: { type: 'string', maxLength: 250, nullable: true },
        sortOrder: { type: 'integer', minimum: 0, maximum: 999, default: 0 },
      },
    },
  })
  @ApiCreatedResponse({ description: 'Image attached to the product.' })
  @ApiBadRequestResponse({
    description: 'Image is invalid or does not meet supported requirements.',
  })
  @ApiConflictResponse({ description: 'Image or sort order already exists.' })
  @ApiNotFoundResponse({
    description: 'Product or uploaded Cloudinary image not found.',
  })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  addImage(
    @Param('id', ParseUUIDPipe) productId: string,
    @Body(new ZodValidationPipe(createProductImageSchema))
    body: CreateProductImageInput,
  ) {
    return this.products.addImage(productId, body);
  }

  @Patch(':id/images/:imageId')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Update product image alt text or sort order' })
  @ApiOkResponse({ description: 'Product image updated.' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiConflictResponse({ description: 'Sort order is already in use.' })
  @ApiNotFoundResponse({ description: 'Product image not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  updateImage(
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Body(new ZodValidationPipe(updateProductImageSchema))
    body: UpdateProductImageInput,
  ) {
    return this.products.updateImage(productId, imageId, body);
  }

  @Delete(':id/images/:imageId')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Delete an image from Cloudinary and detach it from a product',
  })
  @ApiOkResponse({ description: 'Product image deleted.' })
  @ApiConflictResponse({
    description: 'Legacy image has no Cloudinary publicId.',
  })
  @ApiNotFoundResponse({ description: 'Product image not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  async removeImage(
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    await this.products.removeImage(productId, imageId);
    return { message: 'Product image deleted.' };
  }
}
