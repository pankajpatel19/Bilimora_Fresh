import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { CategoriesService } from '../categories/categories.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryService } from './cloudinary.service.js';
import type {
  AdminProductListQuery,
  CreateProductImageInput,
  CreateProductInput,
  PublicProductListQuery,
  UpdateProductImageInput,
  UpdateProductInput,
} from './products.schemas.js';

const productSelect = {
  id: true,
  name: true,
  description: true,
  categoryId: true,
  unit: true,
  unitPrice: true,
  stockQuantity: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
  images: {
    select: {
      id: true,
      url: true,
      altText: true,
      sortOrder: true,
    },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.ProductSelect;

const productImageSelect = {
  id: true,
  url: true,
  altText: true,
  sortOrder: true,
} satisfies Prisma.ProductImageSelect;

type ProductRecord = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

const maximumImageBytes = 5 * 1024 * 1024;
const allowedImageFormats = new Set(['avif', 'jpeg', 'jpg', 'png', 'webp']);

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: CategoriesService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  async listPublic(query: PublicProductListQuery) {
    const where = this.buildWhere(query, true);
    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [
          { [query.sortBy]: query.sortOrder },
          { id: 'asc' },
        ],
        select: productSelect,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      items: products.map((product) => this.toPublicProduct(product)),
      pagination: this.pagination(query.page, query.pageSize, total),
    };
  }

  async listForAdmin(query: AdminProductListQuery) {
    const where = this.buildWhere(query, false);
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [
          { [query.sortBy]: query.sortOrder },
          { id: 'asc' },
        ],
        select: productSelect,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      items,
      pagination: this.pagination(query.page, query.pageSize, total),
    };
  }

  async findPublicById(id: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id,
        status: { in: ['ACTIVE', 'UNAVAILABLE'] },
        category: { is: { isActive: true } },
      },
      select: productSelect,
    });

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    return this.toPublicProduct(product);
  }

  async findForAdminById(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      select: productSelect,
    });

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    return product;
  }

  findForCart(transaction: Prisma.TransactionClient, id: string) {
    return transaction.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        unit: true,
        unitPrice: true,
        stockQuantity: true,
        status: true,
        category: { select: { isActive: true } },
      },
    });
  }

  async create(data: CreateProductInput) {
    await this.categories.findActiveById(data.categoryId);

    return this.prisma.product.create({
      data: {
        name: data.name,
        description: data.description,
        categoryId: data.categoryId,
        unit: data.unit,
        unitPrice: new Prisma.Decimal(data.unitPrice),
        stockQuantity: new Prisma.Decimal(0),
        status: 'ACTIVE',
      },
      select: productSelect,
    });
  }

  async update(id: string, data: UpdateProductInput) {
    const currentProduct = await this.prisma.product.findUnique({
      where: { id },
      select: { id: true, categoryId: true },
    });
    if (!currentProduct) {
      throw new NotFoundException('Product not found.');
    }

    if (data.categoryId !== undefined) {
      await this.categories.findActiveById(data.categoryId);
    } else if (data.status === 'ACTIVE') {
      await this.categories.findActiveById(currentProduct.categoryId);
    }
    const { unitPrice, ...productData } = data;
    try {
      return await this.prisma.product.update({
        where: { id },
        data: {
          ...productData,
          ...(unitPrice === undefined
            ? {}
            : { unitPrice: new Prisma.Decimal(unitPrice) }),
        },
        select: productSelect,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2025')) {
        throw new NotFoundException('Product not found.');
      }

      throw error;
    }
  }

  async createImageUploadSignature(productId: string) {
    await this.ensureProductExists(productId);
    return this.cloudinary.createUploadSignature(productId);
  }

  async addImage(productId: string, data: CreateProductImageInput) {
    await this.ensureProductExists(productId);
    if (!isProductImagePublicId(productId, data.publicId)) {
      throw new BadRequestException(
        'Image publicId was not issued for this product.',
      );
    }

    const resource = await this.cloudinary.getImageResource(data.publicId);
    if (
      resource.publicId !== data.publicId ||
      resource.resourceType !== 'image' ||
      !allowedImageFormats.has(resource.format.toLowerCase()) ||
      !Number.isSafeInteger(resource.bytes) ||
      resource.bytes <= 0 ||
      resource.bytes > maximumImageBytes
    ) {
      await this.cloudinary.deleteImage(data.publicId);
      throw new BadRequestException(
        'Uploaded image does not meet the supported image requirements.',
      );
    }

    try {
      return await this.prisma.productImage.create({
        data: {
          productId,
          publicId: resource.publicId,
          url: resource.secureUrl,
          altText: data.altText,
          sortOrder: data.sortOrder,
        },
        select: productImageSelect,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2002')) {
        throw new ConflictException(
          'An image already exists with this publicId or sortOrder.',
        );
      }
      if (isPrismaErrorCode(error, 'P2003')) {
        throw new NotFoundException('Product not found.');
      }

      throw error;
    }
  }

  async updateImage(
    productId: string,
    imageId: string,
    data: UpdateProductImageInput,
  ) {
    try {
      return await this.prisma.productImage.update({
        where: { id: imageId, productId },
        data,
        select: productImageSelect,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2025')) {
        throw new NotFoundException('Product image not found.');
      }
      if (isPrismaErrorCode(error, 'P2002')) {
        throw new ConflictException(
          'Another image already uses this sortOrder.',
        );
      }

      throw error;
    }
  }

  async removeImage(productId: string, imageId: string): Promise<void> {
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
      select: { id: true, publicId: true },
    });

    if (!image) {
      throw new NotFoundException('Product image not found.');
    }
    if (!image.publicId) {
      throw new ConflictException(
        'This legacy image has no Cloudinary publicId and cannot be safely deleted.',
      );
    }

    await this.cloudinary.deleteImage(image.publicId);
    const result = await this.prisma.productImage.deleteMany({
      where: { id: imageId, productId },
    });

    if (result.count !== 1) {
      throw new NotFoundException('Product image not found.');
    }
  }

  private buildWhere(
    query: PublicProductListQuery | AdminProductListQuery,
    publicOnly: boolean,
  ): Prisma.ProductWhereInput {
    const where: Prisma.ProductWhereInput = {};

    if (publicOnly) {
      where.status = { in: ['ACTIVE', 'UNAVAILABLE'] };
      where.category = { is: { isActive: true } };
    } else if ('status' in query && query.status !== undefined) {
      where.status = query.status;
    }

    if (query.q) {
      where.name = { contains: query.q, mode: 'insensitive' };
    }
    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }
    if (query.unit) {
      where.unit = query.unit;
    }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.unitPrice = {
        ...(query.minPrice === undefined
          ? {}
          : { gte: new Prisma.Decimal(query.minPrice) }),
        ...(query.maxPrice === undefined
          ? {}
          : { lte: new Prisma.Decimal(query.maxPrice) }),
      };
    }

    return where;
  }

  private toPublicProduct(product: ProductRecord) {
    const { stockQuantity, ...publicProduct } = product;
    return {
      ...publicProduct,
      available:
        product.status === 'ACTIVE' &&
        stockQuantity.greaterThan(new Prisma.Decimal(0)),
    };
  }

  private pagination(page: number, pageSize: number, total: number) {
    return {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  private async ensureProductExists(productId: string): Promise<void> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found.');
    }
  }
}

function isProductImagePublicId(productId: string, publicId: string): boolean {
  const escapedProductId = productId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `^products/${escapedProductId}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`,
    'i',
  ).test(publicId);
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}
