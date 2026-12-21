import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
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
  adminDeliveriesQuerySchema,
  updateDeliveryStatusSchema,
} from './delivery.schemas.js';
import type {
  AdminDeliveriesQuery,
  UpdateDeliveryStatusInput,
} from './delivery.schemas.js';
import { DeliveryService } from './delivery.service.js';

@ApiTags('Delivery')
@Controller('delivery')
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get('admin')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'List deliveries for administrators' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: [
      'PENDING',
      'ASSIGNED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'FAILED',
      'CANCELLED',
    ],
  })
  @ApiOkResponse({ description: 'Paginated deliveries and order details.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  listForAdmin(
    @Query(new ZodValidationPipe(adminDeliveriesQuerySchema))
    query: AdminDeliveriesQuery,
  ) {
    return this.delivery.listForAdmin(query);
  }

  @Get('admin/orders/:orderId')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get delivery details for any order' })
  @ApiOkResponse({ description: 'Delivery status and address snapshot.' })
  @ApiNotFoundResponse({ description: 'Delivery not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  findForAdmin(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.delivery.findForAdmin(orderId);
  }

  @Get('orders/:orderId')
  @Roles('CUSTOMER')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get delivery details for an owned order' })
  @ApiOkResponse({ description: 'Delivery status and address snapshot.' })
  @ApiNotFoundResponse({ description: 'Delivery not found.' })
  @ApiForbiddenResponse({ description: 'Customer role required.' })
  findForCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.delivery.findForCustomer(user.id, orderId);
  }

  @Patch('admin/orders/:orderId/status')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Advance or retry a delivery through a valid status transition',
    description:
      'FAILED deliveries may be retried by moving them back to ASSIGNED. Dispatch and delivery completion also update order status transactionally.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['status'],
      properties: {
        status: {
          type: 'string',
          enum: ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED'],
        },
      },
    },
  })
  @ApiOkResponse({ description: 'Delivery status updated.' })
  @ApiBadRequestResponse({ description: 'Invalid delivery status input.' })
  @ApiConflictResponse({
    description: 'Invalid or concurrently changed delivery/order state.',
  })
  @ApiNotFoundResponse({ description: 'Delivery not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  updateStatus(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(updateDeliveryStatusSchema))
    body: UpdateDeliveryStatusInput,
  ) {
    return this.delivery.updateStatus(orderId, body);
  }
}
