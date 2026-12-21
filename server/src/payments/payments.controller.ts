import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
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
import { PaymentsService } from './payments.service.js';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('orders/:orderId')
  @Roles('CUSTOMER')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get payment status for an owned order' })
  @ApiOkResponse({ description: 'Payment methods, states, and amounts.' })
  @ApiNotFoundResponse({ description: 'Order not found.' })
  @ApiForbiddenResponse({ description: 'Customer role required.' })
  findForCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.payments.findForCustomer(user.id, orderId);
  }

  @Get('admin/orders/:orderId')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get payment status for any order' })
  @ApiOkResponse({ description: 'Payment methods, states, and amounts.' })
  @ApiNotFoundResponse({ description: 'Order not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  findForAdmin(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.payments.findForAdmin(orderId);
  }

  @Post('admin/orders/:orderId/cod-collection')
  @HttpCode(HttpStatus.OK)
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Record that cash was collected for a dispatched COD order',
  })
  @ApiOkResponse({ description: 'COD payment marked paid.' })
  @ApiConflictResponse({
    description: 'Order is not dispatched or the COD payment is not pending.',
  })
  @ApiNotFoundResponse({ description: 'Order or COD payment not found.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  recordCodCollection(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.payments.recordCodCollection(orderId);
  }
}
