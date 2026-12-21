import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { UsersService } from './users.service.js';
import {
  createAddressSchema,
  updateAddressSchema,
  updateProfileSchema,
} from './users.schemas.js';
import type {
  CreateAddressInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from './users.schemas.js';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Patch('me')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Update the authenticated customer profile' })
  @ApiOkResponse({
    description: 'Updated profile without credentials or token data.',
  })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiNotFoundResponse({ description: 'User no longer exists.' })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ) {
    return this.users.updateProfile(user.id, body);
  }

  @Get('me/addresses')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'List the authenticated customer addresses' })
  @ApiOkResponse({ description: 'Customer addresses.' })
  listAddresses(@CurrentUser() user: AuthenticatedUser) {
    return this.users.findAddresses(user.id);
  }

  @Post('me/addresses')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Add an address for the authenticated customer' })
  @ApiCreatedResponse({ description: 'Address created.' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  createAddress(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createAddressSchema)) body: CreateAddressInput,
  ) {
    return this.users.createAddress(user.id, body);
  }

  @Get('me/addresses/:addressId')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get one of the authenticated customer addresses' })
  @ApiOkResponse({ description: 'Customer address.' })
  @ApiNotFoundResponse({ description: 'Address not found.' })
  findAddress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('addressId', ParseUUIDPipe) addressId: string,
  ) {
    return this.users.findAddressById(user.id, addressId);
  }

  @Patch('me/addresses/:addressId')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Update one of the authenticated customer addresses',
  })
  @ApiOkResponse({ description: 'Updated address.' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiNotFoundResponse({ description: 'Address not found.' })
  updateAddress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('addressId', ParseUUIDPipe) addressId: string,
    @Body(new ZodValidationPipe(updateAddressSchema)) body: UpdateAddressInput,
  ) {
    return this.users.updateAddress(user.id, addressId, body);
  }

  @Delete('me/addresses/:addressId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Delete one of the authenticated customer addresses',
  })
  @ApiNoContentResponse({ description: 'Address deleted.' })
  @ApiNotFoundResponse({ description: 'Address not found.' })
  deleteAddress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('addressId', ParseUUIDPipe) addressId: string,
  ): Promise<void> {
    return this.users.deleteAddress(user.id, addressId);
  }
}
