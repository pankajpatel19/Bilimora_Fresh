import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBody,
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthCookieService } from './auth-cookie.service.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import type { AuthenticatedUser } from './decorators/current-user.decorator.js';
import { Public } from './decorators/public.decorator.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from './auth.schemas.js';
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from './auth.schemas.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { RateLimit } from './decorators/rate-limit.decorator.js';

interface CookieRequest extends Request {
  cookies: Record<string, string>;
}

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: AuthCookieService,
  ) {}

  @Public()
  @Get('csrf')
  @ApiOperation({ summary: 'Issue a CSRF token for browser requests' })
  @ApiOkResponse({
    description:
      'CSRF token is returned in the body and also stored in an HTTP-only cookie.',
    schema: {
      type: 'object',
      properties: { csrfToken: { type: 'string' } },
    },
  })
  csrf(
    @Req() request: CookieRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
    const csrfToken = this.cookies.setCsrfCookie(
      response,
      request.cookies[this.cookies.csrfCookieName],
    );
    return { csrfToken };
  }

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit({ limit: 5, windowMs: 60_000 })
  @ApiSecurity('csrf-token')
  @ApiOperation({ summary: 'Register a customer account' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiConflictResponse({ description: 'Email or phone is already registered.' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'email', 'phone', 'password', 'passwordConfirmation'],
      properties: {
        name: { type: 'string', maxLength: 120 },
        email: { type: 'string', format: 'email', maxLength: 254 },
        phone: {
          type: 'string',
          description: 'Indian mobile number or E.164 number.',
        },
        password: { type: 'string', minLength: 12, maxLength: 128 },
        passwordConfirmation: { type: 'string', minLength: 12, maxLength: 128 },
      },
    },
  })
  @ApiCreatedResponse({
    description:
      'Customer account created. Public registration always assigns CUSTOMER.',
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string' },
        email: { type: 'string', format: 'email' },
        phone: { type: 'string' },
        role: { type: 'string', enum: ['CUSTOMER', 'ADMIN'] },
      },
    },
  })
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
  ) {
    return this.auth.register(body);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ limit: 5, windowMs: 60_000 })
  @ApiSecurity('csrf-token')
  @ApiOperation({
    summary: 'Log in with email and password',
    description:
      'Requires a CSRF token from GET /auth/csrf. Sets short-lived access and refresh tokens as HTTP-only cookies.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', maxLength: 128 },
      },
    },
  })
  @ApiOkResponse({
    description:
      'Authenticated. Access and refresh tokens are set as HTTP-only cookies.',
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid credentials or inactive account.',
  })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(body);
    this.cookies.setTokenCookies(response, result.tokens);
    return { user: result.user };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiSecurity('csrf-token')
  @ApiOperation({
    summary: 'Rotate the refresh token and issue a new access token',
    description:
      'Requires a CSRF token from GET /auth/csrf. Reusing an old refresh token revokes its session.',
  })
  @ApiOkResponse({
    description: 'New HTTP-only access and refresh cookies were set.',
  })
  @ApiUnauthorizedResponse({
    description: 'Refresh token is invalid, expired, or revoked.',
  })
  async refresh(
    @Req() request: CookieRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const tokens = await this.auth.refresh(
      request.cookies[this.cookies.refreshCookieName],
    );
    this.cookies.setTokenCookies(response, tokens);
    return { message: 'Session refreshed.' };
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiSecurity('csrf-token')
  @ApiOperation({
    summary: 'Revoke the current refresh session and clear cookies',
    description: 'Requires a CSRF token from GET /auth/csrf.',
  })
  @ApiNoContentResponse({
    description: 'Session revoked when present; cookies cleared.',
  })
  async logout(
    @Req() request: CookieRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(request.cookies[this.cookies.refreshCookieName]);
    this.cookies.clearTokenCookies(response);
  }

  @Get('me')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get the authenticated user profile' })
  @ApiOkResponse({
    description: 'Current user profile without credentials or token data.',
  })
  @ApiUnauthorizedResponse({
    description: 'Access token is missing, invalid, expired, or revoked.',
  })
  me(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit({ limit: 3, windowMs: 60_000 })
  @ApiSecurity('csrf-token')
  @ApiOperation({
    summary: 'Request a password reset email',
    description:
      'Requires a CSRF token. Always returns the same response, whether or not the email belongs to an account.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['email'],
      properties: { email: { type: 'string', format: 'email' } },
    },
  })
  @ApiAcceptedResponse({
    description:
      'Generic response that does not reveal whether the account exists.',
  })
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema))
    body: ForgotPasswordInput,
  ) {
    await this.auth.requestPasswordReset(body.email);
    return {
      message:
        'If an account exists, password reset instructions will be sent.',
    };
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ limit: 5, windowMs: 60_000 })
  @ApiSecurity('csrf-token')
  @ApiOperation({
    summary: 'Set a new password using a single-use reset token',
    description:
      'Requires a CSRF token. Successful reset consumes the token and revokes existing sessions.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['token', 'password', 'passwordConfirmation'],
      properties: {
        token: { type: 'string' },
        password: { type: 'string', minLength: 12, maxLength: 128 },
        passwordConfirmation: { type: 'string', minLength: 12, maxLength: 128 },
      },
    },
  })
  @ApiOkResponse({
    description: 'Password changed and all existing refresh sessions revoked.',
  })
  @ApiBadRequestResponse({
    description: 'Reset token is invalid, expired, or already used.',
  })
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    body: ResetPasswordInput,
  ) {
    await this.auth.resetPassword(body);
    return { message: 'Password has been reset. Please log in again.' };
  }

  @Patch('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ limit: 5, windowMs: 60_000 })
  @ApiCookieAuth('access_token')
  @ApiSecurity('csrf-token')
  @ApiOperation({
    summary: 'Change the authenticated user password',
    description:
      'Requires authentication, a CSRF token, and the current password. Existing sessions are revoked.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['currentPassword', 'newPassword', 'newPasswordConfirmation'],
      properties: {
        currentPassword: { type: 'string', maxLength: 128 },
        newPassword: { type: 'string', minLength: 12, maxLength: 128 },
        newPasswordConfirmation: {
          type: 'string',
          minLength: 12,
          maxLength: 128,
        },
      },
    },
  })
  @ApiNoContentResponse({
    description:
      'Password changed, all sessions revoked, and auth cookies cleared.',
  })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(changePasswordSchema))
    body: ChangePasswordInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.changePassword(user.id, body);
    this.cookies.clearTokenCookies(response);
  }
}
