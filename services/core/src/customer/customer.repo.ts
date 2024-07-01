import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CustomerRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('Customer service');

  async findAll() {
    return await this.prisma.customer.findMany({});
  }

  async findFrist(params: Prisma.CustomerFindFirstArgs) {
    return await this.prisma.customer.findFirst(params);
  }

  async findMany(params: Prisma.CustomerFindManyArgs) {
    return await this.prisma.customer.findMany(params);
  }

  async create(params: Prisma.CustomerCreateArgs) {
    return await this.prisma.customer.create(params);
  }

  async createMany(params: Prisma.CustomerCreateManyArgs) {
    return await this.prisma.customer.createMany(params);
  }

  async update(params: Prisma.CustomerUpdateArgs) {
    return await this.prisma.customer.update(params);
  }

  async updateMany(params: Prisma.CustomerUpdateManyArgs) {
    return await this.prisma.customer.updateMany(params);
  }

  async count(params: Prisma.CustomerCountArgs) {
    return await this.prisma.customer.count(params);
  }

  async delete(params: Prisma.CustomerDeleteArgs) {
    return await this.prisma.customer.delete(params);
  }

  async deleteMany(params: Prisma.CustomerDeleteManyArgs) {
    return await this.prisma.customer.deleteMany(params);
  }
}
