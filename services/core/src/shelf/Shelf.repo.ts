import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ShelfRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('shelf product service');

  async findAll() {
    return await this.prisma.shelf.findMany({});
  }

  async findFrist(params: Prisma.ShelfFindFirstArgs) {
    return await this.prisma.shelf.findFirst(params);
  }

  async findMany(params: Prisma.ShelfFindManyArgs) {
    return await this.prisma.shelf.findMany(params);
  }

  async create(params: Prisma.ShelfCreateArgs) {
    return await this.prisma.shelf.create(params);
  }

  async createMany(params: Prisma.ShelfCreateManyArgs) {
    return await this.prisma.shelf.createMany(params);
  }

  async update(params: Prisma.ShelfUpdateArgs) {
    return await this.prisma.shelf.update(params);
  }

  async updateMany(params: Prisma.ShelfUpdateManyArgs) {
    return await this.prisma.shelf.updateMany(params);
  }

  async count(params: Prisma.ShelfCountArgs) {
    return await this.prisma.shelf.count(params);
  }

  async delete(params: Prisma.ShelfDeleteArgs) {
    return await this.prisma.shelf.delete(params);
  }

  async deleteMany(params: Prisma.ShelfDeleteManyArgs) {
    return await this.prisma.shelf.deleteMany(params);
  }
}
