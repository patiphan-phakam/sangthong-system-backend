import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductTypeRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('productType service');

  async findAll() {
    return await this.prisma.productType.findMany({});
  }

  async findFrist(params: Prisma.ProductTypeFindFirstArgs) {
    return await this.prisma.productType.findFirst(params);
  }

  async findMany(params: Prisma.ProductTypeFindManyArgs) {
    return await this.prisma.productType.findMany(params);
  }

  async create(params: Prisma.ProductTypeCreateArgs) {
    return await this.prisma.productType.create(params);
  }

  async createMany(params: Prisma.ProductTypeCreateManyArgs) {
    return await this.prisma.productType.createMany(params);
  }

  async update(params: Prisma.ProductTypeUpdateArgs) {
    return await this.prisma.productType.update(params);
  }

  async updateMany(params: Prisma.ProductTypeUpdateManyArgs) {
    return await this.prisma.productType.updateMany(params);
  }

  async count(params: Prisma.ProductTypeCountArgs) {
    return await this.prisma.productType.count(params);
  }

  async delete(params: Prisma.ProductTypeDeleteArgs) {
    return await this.prisma.productType.delete(params);
  }

  async deleteMany(params: Prisma.ProductTypeDeleteManyArgs) {
    return await this.prisma.productType.deleteMany(params);
  }
}
