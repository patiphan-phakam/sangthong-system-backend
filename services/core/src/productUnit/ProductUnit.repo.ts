import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductUnitRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('productUnit service');

  async findAll() {
    return await this.prisma.productUnit.findMany({});
  }

  async findFrist(params: Prisma.ProductUnitFindFirstArgs) {
    return await this.prisma.productUnit.findFirst(params);
  }

  async findMany(params: Prisma.ProductUnitFindManyArgs) {
    return await this.prisma.productUnit.findMany(params);
  }

  async create(params: Prisma.ProductUnitCreateArgs) {
    return await this.prisma.productUnit.create(params);
  }

  async createMany(params: Prisma.ProductUnitCreateManyArgs) {
    return await this.prisma.productUnit.createMany(params);
  }

  async update(params: Prisma.ProductUnitUpdateArgs) {
    return await this.prisma.productUnit.update(params);
  }

  async updateMany(params: Prisma.ProductUnitUpdateManyArgs) {
    return await this.prisma.productUnit.updateMany(params);
  }

  async count(params: Prisma.ProductUnitCountArgs) {
    return await this.prisma.productUnit.count(params);
  }

  async delete(params: Prisma.ProductUnitDeleteArgs) {
    return await this.prisma.productUnit.delete(params);
  }

  async deleteMany(params: Prisma.ProductUnitDeleteManyArgs) {
    return await this.prisma.productUnit.deleteMany(params);
  }
}
