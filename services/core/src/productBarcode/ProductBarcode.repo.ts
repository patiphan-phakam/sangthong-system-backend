import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductBarcodeRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('productBarcode service');

  async findAll() {
    return await this.prisma.productBarcode.findMany({});
  }

  async findFrist(params: Prisma.ProductBarcodeFindFirstArgs) {
    return await this.prisma.productBarcode.findFirst(params);
  }

  async findMany(params: Prisma.ProductBarcodeFindManyArgs) {
    return await this.prisma.productBarcode.findMany(params);
  }

  async create(params: Prisma.ProductBarcodeCreateArgs) {
    return await this.prisma.productBarcode.create(params);
  }

  async createMany(params: Prisma.ProductBarcodeCreateManyArgs) {
    return await this.prisma.productBarcode.createMany(params);
  }

  async update(params: Prisma.ProductBarcodeUpdateArgs) {
    return await this.prisma.productBarcode.update(params);
  }

  async updateMany(params: Prisma.ProductBarcodeUpdateManyArgs) {
    return await this.prisma.productBarcode.updateMany(params);
  }

  async count(params: Prisma.ProductBarcodeCountArgs) {
    return await this.prisma.productBarcode.count(params);
  }

  async delete(params: Prisma.ProductBarcodeDeleteArgs) {
    return await this.prisma.productBarcode.delete(params);
  }

  async deleteMany(params: Prisma.ProductBarcodeDeleteManyArgs) {
    return await this.prisma.productBarcode.deleteMany(params);
  }
}
