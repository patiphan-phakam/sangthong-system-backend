import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationLineCustomerRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('transportationLineCustomer service');

  async findAll() {
    return await this.prisma.transportationLineCustomer.findMany({});
  }

  async sql(sql: string) {
    return await this.prisma.$queryRaw(Prisma.raw(sql));
  }

  async findFrist(params: Prisma.TransportationLineCustomerFindFirstArgs) {
    return await this.prisma.transportationLineCustomer.findFirst(params);
  }

  async findMany(params: Prisma.TransportationLineCustomerFindManyArgs) {
    return await this.prisma.transportationLineCustomer.findMany(params);
  }

  async create(params: Prisma.TransportationLineCustomerCreateArgs) {
    return await this.prisma.transportationLineCustomer.create(params);
  }

  async createMany(params: Prisma.TransportationLineCustomerCreateManyArgs) {
    return await this.prisma.transportationLineCustomer.createMany(params);
  }

  async update(params: Prisma.TransportationLineCustomerUpdateArgs) {
    return await this.prisma.transportationLineCustomer.update(params);
  }

  async updateMany(params: Prisma.TransportationLineCustomerUpdateManyArgs) {
    return await this.prisma.transportationLineCustomer.updateMany(params);
  }

  async count(params: Prisma.TransportationLineCustomerCountArgs) {
    return await this.prisma.transportationLineCustomer.count(params);
  }

  async delete(params: Prisma.TransportationLineCustomerDeleteArgs) {
    return await this.prisma.transportationLineCustomer.delete(params);
  }

  async deleteMany(params: Prisma.TransportationLineCustomerDeleteManyArgs) {
    return await this.prisma.transportationLineCustomer.deleteMany(params);
  }
}
