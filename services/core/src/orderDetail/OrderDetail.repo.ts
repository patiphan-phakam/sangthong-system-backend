import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class OrderDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('orderDetail product service');

  async findAll() {
    return await this.prisma.orderDetail.findMany({});
  }

  async findFrist(params: Prisma.OrderDetailFindFirstArgs) {
    return await this.prisma.orderDetail.findFirst(params);
  }

  async findMany(params: Prisma.OrderDetailFindManyArgs) {
    return await this.prisma.orderDetail.findMany(params);
  }

  async create(params: Prisma.OrderDetailCreateArgs) {
    return await this.prisma.orderDetail.create(params);
  }

  async createMany(params: Prisma.OrderDetailCreateManyArgs) {
    return await this.prisma.orderDetail.createMany(params);
  }

  async update(params: Prisma.OrderDetailUpdateArgs) {
    return await this.prisma.orderDetail.update(params);
  }

  async updateMany(params: Prisma.OrderDetailUpdateManyArgs) {
    return await this.prisma.orderDetail.updateMany(params);
  }

  async count(params: Prisma.OrderDetailCountArgs) {
    return await this.prisma.orderDetail.count(params);
  }

  async delete(params: Prisma.OrderDetailDeleteArgs) {
    return await this.prisma.orderDetail.delete(params);
  }

  async deleteMany(params: Prisma.OrderDetailDeleteManyArgs) {
    return await this.prisma.orderDetail.deleteMany(params);
  }
}
