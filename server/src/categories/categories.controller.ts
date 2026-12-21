import {
  Body,
  Controller,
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
import { Public } from '../auth/decorators/public.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  createCategorySchema,
  updateCategorySchema,
} from './categories.schemas.js';
import type {
  CreateCategoryInput,
  UpdateCategoryInput,
} from './categories.schemas.js';
import { CategoriesService } from './categories.service.js';

@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get('admin')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'List all categories for administrators' })
  @ApiOkResponse({ description: 'Active and inactive categories.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  listAll() {
    return this.categories.listAll();
  }

  @Get()
  @Public()
  @ApiOperation({ summary: 'List active categories' })
  @ApiOkResponse({ description: 'Active categories, ordered by name.' })
  listActive() {
    return this.categories.listActive();
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'Get an active category by ID' })
  @ApiOkResponse({ description: 'Active category.' })
  @ApiNotFoundResponse({ description: 'Category not found.' })
  findActiveById(@Param('id', ParseUUIDPipe) id: string) {
    return this.categories.findActiveById(id);
  }

  @Post()
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Create a category' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'slug'],
      properties: {
        name: { type: 'string', maxLength: 80 },
        slug: {
          type: 'string',
          maxLength: 100,
          pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
        },
        description: { type: 'string', maxLength: 2000, nullable: true },
      },
    },
  })
  @ApiCreatedResponse({ description: 'Category created.' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiConflictResponse({ description: 'Category slug already exists.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  create(
    @Body(new ZodValidationPipe(createCategorySchema))
    body: CreateCategoryInput,
  ) {
    return this.categories.create(body);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Update or deactivate a category',
    description:
      'Set isActive to false to deactivate without breaking product references.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      minProperties: 1,
      properties: {
        name: { type: 'string', maxLength: 80 },
        slug: {
          type: 'string',
          maxLength: 100,
          pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
        },
        description: { type: 'string', maxLength: 2000, nullable: true },
        isActive: { type: 'boolean' },
      },
    },
  })
  @ApiOkResponse({ description: 'Category updated.' })
  @ApiBadRequestResponse({ description: 'Input validation failed.' })
  @ApiConflictResponse({ description: 'Category slug already exists.' })
  @ApiForbiddenResponse({ description: 'Administrator role required.' })
  @ApiNotFoundResponse({ description: 'Category not found.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCategorySchema))
    body: UpdateCategoryInput,
  ) {
    return this.categories.update(id, body);
  }
}
