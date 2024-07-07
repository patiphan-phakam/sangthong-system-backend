import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductPriceRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('productPrice service');

  async findAll() {
    return await this.prisma.productPrice.findMany({});
  }

  async findFrist(params: Prisma.ProductPriceFindFirstArgs) {
    return await this.prisma.productPrice.findFirst(params);
  }

  async findMany(params: Prisma.ProductPriceFindManyArgs) {
    return await this.prisma.productPrice.findMany(params);
  }

  async create(params: Prisma.ProductPriceCreateArgs) {
    return await this.prisma.productPrice.create(params);
  }

  async createMany(params: Prisma.ProductPriceCreateManyArgs) {
    return await this.prisma.productPrice.createMany(params);
  }

  async update(params: Prisma.ProductPriceUpdateArgs) {
    return await this.prisma.productPrice.update(params);
  }

  async updateMany(params: Prisma.ProductPriceUpdateManyArgs) {
    return await this.prisma.productPrice.updateMany(params);
  }

  async count(params: Prisma.ProductPriceCountArgs) {
    return await this.prisma.productPrice.count(params);
  }

  async delete(params: Prisma.ProductPriceDeleteArgs) {
    return await this.prisma.productPrice.delete(params);
  }

  async deleteMany(params: Prisma.ProductPriceDeleteManyArgs) {
    return await this.prisma.productPrice.deleteMany(params);
  }
}
