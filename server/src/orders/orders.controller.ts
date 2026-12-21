import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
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
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  adminOrdersQuerySchema,
  checkoutOrderSchema,
  customerOrdersQuerySchema,
  idempotencyKeySchema,
  updateOrderStatusSchema,
} from './orders.schemas.js';
import type {
  AdminOrdersQuery,
  CheckoutOrderInput,
  CustomerOrdersQuery,
  UpdateOrderStatusInput,
} from './orders.schemas.js';
import { OrdersService } from './orders.service.js';

@ApiTags('Orders')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('admin')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'List orders for administrators' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: [
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED',
    ],
  })
  @ApiOkResponse({ description: 'Paginated orders with customer details.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  listForAdmin(
    @Query(new ZodValidationPipe(adminOrdersQuerySchema))
    query: AdminOrdersQuery,
  ) {
    return this.orders.listForAdmin(query);
  }

  @Get('admin/:orderId')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get any order for administrators' })
  @ApiOkResponse({ description: 'Order details and delivery snapshot.' })
  @ApiNotFoundResponse({ description: 'Order not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  findForAdmin(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.orders.findForAdmin(orderId);
  }

  @Get()
  @Roles('CUSTOMER')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'List orders for the signed-in customer' })
  @ApiOkResponse({ description: 'Paginated customer order history.' })
  @ApiForbiddenResponse({ description: 'Customer role required.' })
  listForCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(customerOrdersQuerySchema))
    query: CustomerOrdersQuery,
  ) {
    return this.orders.listForCustomer(user.id, query);
  }

  @Get(':orderId')
  @Roles('CUSTOMER')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get an order owned by the signed-in customer' })
  @ApiOkResponse({ description: 'Order details and delivery snapshot.' })
  @ApiNotFoundResponse({ description: 'Order not found.' })
  @ApiForbiddenResponse({ description: 'Customer role required.' })
  findForCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.findForCustomer(user.id, orderId);
  }

  @Post()
  @Roles('CUSTOMER')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Place a cash-on-delivery order from the current cart',
    description:
      'The API re-reads current prices and stock, snapshots the owned saved address, and atomically creates the order while reserving stock and clearing the cart. Delivery charge is currently ₹0.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      'A UUID generated once for this checkout attempt. Reuse it for retries; use a new key for a new order.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['addressId'],
      properties: {
        addressId: { type: 'string', format: 'uuid' },
        customerNote: { type: 'string', maxLength: 500, nullable: true },
      },
    },
  })
  @ApiCreatedResponse({ description: 'Order created or replayed safely.' })
  @ApiBadRequestResponse({
    description: 'Empty cart, invalid key, or invalid customer note.',
  })
  @ApiConflictResponse({
    description:
      'Product or stock changed, or the idempotency key was reused with a different request.',
  })
  @ApiNotFoundResponse({ description: 'Saved delivery address not found.' })
  @ApiForbiddenResponse({ description: 'Customer role required.' })
  createOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(checkoutOrderSchema))
    body: CheckoutOrderInput,
  ) {
    const keyResult = idempotencyKeySchema.safeParse(idempotencyKey);
    if (!keyResult.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        errors: [
          {
            field: 'Idempotency-Key',
            message: 'A UUID Idempotency-Key header is required.',
          },
        ],
      });
    }

    return this.orders.createOrder(user.id, keyResult.data, body);
  }

  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles('CUSTOMER')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Cancel an owned order before delivery dispatch',
    description:
      'Cancellation is allowed while an order is pending, confirmed, or being prepared. Stock is restored exactly once.',
  })
  @ApiOkResponse({ description: 'Order cancelled.' })
  @ApiConflictResponse({
    description: 'Order has been dispatched or cannot be cancelled.',
  })
  @ApiNotFoundResponse({ description: 'Order not found.' })
  @ApiForbiddenResponse({ description: 'Customer role required.' })
  cancelForCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.cancelForCustomer(user.id, orderId);
  }

  @Patch('admin/:orderId/status')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Advance or cancel an order through a valid status transition',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['status'],
      properties: {
        status: {
          type: 'string',
          enum: [
            'CONFIRMED',
            'PREPARING',
            'OUT_FOR_DELIVERY',
            'DELIVERED',
            'CANCELLED',
          ],
        },
      },
    },
  })
  @ApiOkResponse({ description: 'Order status updated.' })
  @ApiBadRequestResponse({ description: 'Invalid status input.' })
  @ApiConflictResponse({
    description: 'Invalid or concurrently changed order status.',
  })
  @ApiNotFoundResponse({ description: 'Order not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  updateStatus(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(updateOrderStatusSchema))
    body: UpdateOrderStatusInput,
  ) {
    return this.orders.updateStatus(orderId, body);
  }
}
