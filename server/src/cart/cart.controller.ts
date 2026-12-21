import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  addCartItemSchema,
  updateCartItemSchema,
} from './cart.schemas.js';
import type {
  AddCartItemInput,
  UpdateCartItemInput,
} from './cart.schemas.js';
import { CartService } from './cart.service.js';

@ApiTags('Cart')
@ApiCookieAuth('access_token')
@Roles('CUSTOMER')
@ApiForbiddenResponse({ description: 'Customer role required.' })
@Controller('cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  @ApiOperation({ summary: 'Get the signed-in customer cart' })
  @ApiOkResponse({
    description:
      'Current product prices and availability are recalculated on every read.',
  })
  getCart(@CurrentUser() user: AuthenticatedUser) {
    return this.cart.getCart(user.id);
  }

  @Post('items')
  @ApiOperation({ summary: 'Add a product to the signed-in customer cart' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['productId', 'quantity'],
      properties: {
        productId: { type: 'string', format: 'uuid' },
        quantity: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,8})(?:\\.\\d{1,3})?$',
          example: '0.500',
        },
      },
    },
  })
  @ApiCreatedResponse({ description: 'Product added to cart.' })
  @ApiBadRequestResponse({ description: 'Invalid quantity or unit.' })
  @ApiConflictResponse({
    description: 'Product unavailable or requested quantity exceeds stock.',
  })
  @ApiNotFoundResponse({ description: 'Product not found.' })
  addItem(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(addCartItemSchema))
    body: AddCartItemInput,
  ) {
    return this.cart.addItem(user.id, body);
  }

  @Patch('items/:itemId')
  @ApiOperation({ summary: 'Set a cart item quantity' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['quantity'],
      properties: {
        quantity: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,8})(?:\\.\\d{1,3})?$',
        },
      },
    },
  })
  @ApiOkResponse({ description: 'Cart item quantity updated.' })
  @ApiBadRequestResponse({ description: 'Invalid quantity or unit.' })
  @ApiConflictResponse({
    description: 'Product unavailable or requested quantity exceeds stock.',
  })
  @ApiNotFoundResponse({ description: 'Cart item not found.' })
  updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body(new ZodValidationPipe(updateCartItemSchema))
    body: UpdateCartItemInput,
  ) {
    return this.cart.updateItem(user.id, itemId, body);
  }

  @Delete('items/:itemId')
  @ApiOperation({ summary: 'Remove a cart item' })
  @ApiOkResponse({ description: 'Cart item removed.' })
  @ApiNotFoundResponse({ description: 'Cart item not found.' })
  removeItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.cart.removeItem(user.id, itemId);
  }

  @Delete()
  @ApiOperation({ summary: 'Clear the signed-in customer cart' })
  @ApiOkResponse({ description: 'Cart cleared.' })
  clearCart(@CurrentUser() user: AuthenticatedUser) {
    return this.cart.clearCart(user.id);
  }
}
