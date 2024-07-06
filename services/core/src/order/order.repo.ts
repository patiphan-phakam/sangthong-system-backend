import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class OrderRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('order service');

  async findAll(params: Prisma.OrderFindManyArgs) {
    return await this.prisma.order.findMany(params);
  }

  async findFrist(params: Prisma.OrderFindFirstArgs) {
    return await this.prisma.order.findFirst(params);
  }

  async findMany(params: Prisma.OrderFindManyArgs) {
    return await this.prisma.order.findMany(params);
  }

  async create(params: Prisma.OrderCreateArgs) {
    return await this.prisma.order.create(params);
  }

  async createMany(params: Prisma.OrderCreateManyArgs) {
    return await this.prisma.order.createMany(params);
  }

  async update(params: Prisma.OrderUpdateArgs) {
    return await this.prisma.order.update(params);
  }

  async updateMany(params: Prisma.OrderUpdateManyArgs) {
    return await this.prisma.order.updateMany(params);
  }

  async count(params: Prisma.OrderCountArgs) {
    return await this.prisma.order.count(params);
  }

  async delete(params: Prisma.OrderDeleteArgs) {
    return await this.prisma.order.delete(params);
  }

  async deleteMany(params: Prisma.OrderDeleteManyArgs) {
    return await this.prisma.order.deleteMany(params);
  }
}
