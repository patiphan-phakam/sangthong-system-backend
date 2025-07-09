import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class WallBaordBillRepository {
  constructor(private readonly prisma: PrismaService) {}

  // private logger = new Logger('transportationRouteCarImages product service');

  async findAll() {
    return await this.prisma.wallboardBill.findMany({});
  }

  async findFrist(params: Prisma.WallboardBillFindFirstArgs) {
    return await this.prisma.wallboardBill.findFirst(params);
  }

  async findMany(params: Prisma.WallboardBillFindManyArgs) {
    return await this.prisma.wallboardBill.findMany(params);
  }

  async create(params: Prisma.WallboardBillCreateArgs) {
    return await this.prisma.wallboardBill.create(params);
  }

  async createMany(params: Prisma.WallboardBillCreateManyArgs) {
    return await this.prisma.wallboardBill.createMany(params);
  }

  async update(params: Prisma.WallboardBillUpdateArgs) {
    return await this.prisma.wallboardBill.update(params);
  }

  async updateMany(params: Prisma.WallboardBillUpdateManyArgs) {
    return await this.prisma.wallboardBill.updateMany(params);
  }

  async count(params: Prisma.WallboardBillCountArgs) {
    return await this.prisma.wallboardBill.count(params);
  }

  async delete(params: Prisma.WallboardBillDeleteArgs) {
    return await this.prisma.wallboardBill.delete(params);
  }

  async deleteMany(params: Prisma.WallboardBillDeleteManyArgs) {
    return await this.prisma.wallboardBill.deleteMany(params);
  }
}
