import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CustomersPriceRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('CustomersPrice service');

  async findAll() {
    return await this.prisma.customersPrice.findMany({});
  }

  async findFrist(params: Prisma.CustomersPriceFindFirstArgs) {
    return await this.prisma.customersPrice.findFirst(params);
  }

  async findMany(params: Prisma.CustomersPriceFindManyArgs) {
    return await this.prisma.customersPrice.findMany(params);
  }

  async create(params: Prisma.CustomersPriceCreateArgs) {
    return await this.prisma.customersPrice.create(params);
  }

  async createMany(params: Prisma.CustomersPriceCreateManyArgs) {
    return await this.prisma.customersPrice.createMany(params);
  }

  async update(params: Prisma.CustomersPriceUpdateArgs) {
    return await this.prisma.customersPrice.update(params);
  }

  async updateMany(params: Prisma.CustomersPriceUpdateManyArgs) {
    return await this.prisma.customersPrice.updateMany(params);
  }

  async count(params: Prisma.CustomersPriceCountArgs) {
    return await this.prisma.customersPrice.count(params);
  }

  async delete(params: Prisma.CustomersPriceDeleteArgs) {
    return await this.prisma.customersPrice.delete(params);
  }

  async deleteMany(params: Prisma.CustomersPriceDeleteManyArgs) {
    return await this.prisma.customersPrice.deleteMany(params);
  }
}
