import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { AdminService } from './admin.service.js';
import { customerListQuerySchema } from './admin.schemas.js';
import type { CustomerListQuery } from './admin.schemas.js';

@ApiTags('Admin')
@ApiCookieAuth('access_token')
@Roles('ADMIN')
@ApiForbiddenResponse({ description: 'Administrator role required.' })
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('dashboard')
  @ApiOperation({
    summary: 'Get customer, catalog, order, delivery, and COD summary counts',
  })
  @ApiOkResponse({
    description:
      'Current aggregate counts and outstanding COD amount; no time-zone-dependent daily metrics.',
  })
  getDashboardSummary() {
    return this.admin.getDashboardSummary();
  }

  @Get('customers')
  @ApiOperation({ summary: 'Search and paginate customer accounts' })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'isActive', required: false, type: Boolean })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiOkResponse({
    description:
      'Paginated customer records containing no password or authentication data.',
  })
  listCustomers(
    @Query(new ZodValidationPipe(customerListQuerySchema))
    query: CustomerListQuery,
  ) {
    return this.admin.listCustomers(query);
  }

  @Get('customers/:customerId')
  @ApiOperation({
    summary: 'Get a customer profile, saved addresses, and order count',
  })
  @ApiOkResponse({
    description:
      'Customer account information and saved delivery addresses without credentials.',
  })
  @ApiNotFoundResponse({ description: 'Customer not found.' })
  findCustomer(@Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.admin.findCustomerById(customerId);
  }
}
