import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { adjustStockSchema } from './inventory.schemas.js';
import type { AdjustStockInput } from './inventory.schemas.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('Inventory')
@ApiCookieAuth('access_token')
@Roles('ADMIN')
@ApiForbiddenResponse({ description: 'Administrator role required.' })
@Controller('inventory/products')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get(':productId')
  @ApiOperation({ summary: 'Get stock details for a product' })
  @ApiOkResponse({ description: 'Current stock balance and product status.' })
  @ApiNotFoundResponse({ description: 'Product not found.' })
  getStock(@Param('productId', ParseUUIDPipe) productId: string) {
    return this.inventory.getStock(productId);
  }

  @Patch(':productId/adjustment')
  @ApiOperation({
    summary: 'Atomically adjust a product stock balance',
    description:
      'Use a positive delta to add stock or a negative delta to remove stock. Adjustments cannot make stock negative.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['delta'],
      properties: {
        delta: {
          type: 'string',
          pattern: '^-?(?:0|[1-9]\\d{0,8})(?:\\.\\d{1,3})?$',
          example: '5.000',
          description: 'Signed stock change in the product unit.',
        },
      },
    },
  })
  @ApiOkResponse({ description: 'Updated stock balance.' })
  @ApiBadRequestResponse({
    description: 'Invalid adjustment or fractional whole-item quantity.',
  })
  @ApiConflictResponse({
    description: 'Adjustment would make stock negative or exceed its maximum.',
  })
  @ApiNotFoundResponse({ description: 'Product not found.' })
  adjustStock(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body(new ZodValidationPipe(adjustStockSchema))
    body: AdjustStockInput,
  ) {
    return this.inventory.adjustStock(productId, body.delta);
  }
}
