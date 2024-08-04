import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CustomersTypeRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('customersType product service');

  async findAll() {
    return await this.prisma.customersType.findMany({});
  }

  async findFrist(params: Prisma.CustomersTypeFindFirstArgs) {
    return await this.prisma.customersType.findFirst(params);
  }

  async findMany(params: Prisma.CustomersTypeFindManyArgs) {
    return await this.prisma.customersType.findMany(params);
  }

  async create(params: Prisma.CustomersTypeCreateArgs) {
    return await this.prisma.customersType.create(params);
  }

  async createMany(params: Prisma.CustomersTypeCreateManyArgs) {
    return await this.prisma.customersType.createMany(params);
  }

  async update(params: Prisma.CustomersTypeUpdateArgs) {
    return await this.prisma.customersType.update(params);
  }

  async updateMany(params: Prisma.CustomersTypeUpdateManyArgs) {
    return await this.prisma.customersType.updateMany(params);
  }

  async count(params: Prisma.CustomersTypeCountArgs) {
    return await this.prisma.customersType.count(params);
  }

  async delete(params: Prisma.CustomersTypeDeleteArgs) {
    return await this.prisma.customersType.delete(params);
  }

  async deleteMany(params: Prisma.CustomersTypeDeleteManyArgs) {
    return await this.prisma.customersType.deleteMany(params);
  }
}
