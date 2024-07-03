import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('product service');

  async findAll() {
    return await this.prisma.product.findMany({});
  }

  async findFrist(params: Prisma.ProductFindFirstArgs) {
    return await this.prisma.product.findFirst(params);
  }

  async findMany(params: Prisma.ProductFindManyArgs) {
    return await this.prisma.product.findMany(params);
  }

  async create(params: Prisma.ProductCreateArgs) {
    return await this.prisma.product.create(params);
  }

  async createMany(params: Prisma.ProductCreateManyArgs) {
    return await this.prisma.product.createMany(params);
  }

  async update(params: Prisma.ProductUpdateArgs) {
    return await this.prisma.product.update(params);
  }

  async updateMany(params: Prisma.ProductUpdateManyArgs) {
    return await this.prisma.product.updateMany(params);
  }

  async count(params: Prisma.ProductCountArgs) {
    return await this.prisma.product.count(params);
  }

  async delete(params: Prisma.ProductDeleteArgs) {
    return await this.prisma.product.delete(params);
  }

  async deleteMany(params: Prisma.ProductDeleteManyArgs) {
    return await this.prisma.product.deleteMany(params);
  }
}
