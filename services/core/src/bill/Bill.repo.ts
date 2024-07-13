import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('bill product service');

  async findAll() {
    return await this.prisma.bill.findMany({});
  }

  async findFrist(params: Prisma.BillFindFirstArgs) {
    return await this.prisma.bill.findFirst(params);
  }

  async findMany(params: Prisma.BillFindManyArgs) {
    return await this.prisma.bill.findMany(params);
  }

  async create(params: Prisma.BillCreateArgs) {
    return await this.prisma.bill.create(params);
  }

  async createMany(params: Prisma.BillCreateManyArgs) {
    return await this.prisma.bill.createMany(params);
  }

  async update(params: Prisma.BillUpdateArgs) {
    return await this.prisma.bill.update(params);
  }

  async updateMany(params: Prisma.BillUpdateManyArgs) {
    return await this.prisma.bill.updateMany(params);
  }

  async count(params: Prisma.BillCountArgs) {
    return await this.prisma.bill.count(params);
  }

  async delete(params: Prisma.BillDeleteArgs) {
    return await this.prisma.bill.delete(params);
  }

  async deleteMany(params: Prisma.BillDeleteManyArgs) {
    return await this.prisma.bill.deleteMany(params);
  }
}
