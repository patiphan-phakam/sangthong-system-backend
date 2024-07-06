import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ShelfProductRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('shelf product service');

  async findAll() {
    return await this.prisma.shelfProduct.findMany({});
  }

  async findFrist(params: Prisma.ShelfProductFindFirstArgs) {
    return await this.prisma.shelfProduct.findFirst(params);
  }

  async findMany(params: Prisma.ShelfProductFindManyArgs) {
    return await this.prisma.shelfProduct.findMany(params);
  }

  async create(params: Prisma.ShelfProductCreateArgs) {
    return await this.prisma.shelfProduct.create(params);
  }

  async createMany(params: Prisma.ShelfProductCreateManyArgs) {
    return await this.prisma.shelfProduct.createMany(params);
  }

  async update(params: Prisma.ShelfProductUpdateArgs) {
    return await this.prisma.shelfProduct.update(params);
  }

  async updateMany(params: Prisma.ShelfProductUpdateManyArgs) {
    return await this.prisma.shelfProduct.updateMany(params);
  }

  async count(params: Prisma.ShelfProductCountArgs) {
    return await this.prisma.shelfProduct.count(params);
  }

  async delete(params: Prisma.ShelfProductDeleteArgs) {
    return await this.prisma.shelfProduct.delete(params);
  }

  async deleteMany(params: Prisma.ShelfProductDeleteManyArgs) {
    return await this.prisma.shelfProduct.deleteMany(params);
  }
}
