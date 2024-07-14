import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillPackDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billPackDetail product service');

  async findAll() {
    return await this.prisma.billPackDetail.findMany({});
  }

  async findFrist(params: Prisma.BillPackDetailFindFirstArgs) {
    return await this.prisma.billPackDetail.findFirst(params);
  }

  async findMany(params: Prisma.BillPackDetailFindManyArgs) {
    return await this.prisma.billPackDetail.findMany(params);
  }

  async create(params: Prisma.BillPackDetailCreateArgs) {
    return await this.prisma.billPackDetail.create(params);
  }

  async createMany(params: Prisma.BillPackDetailCreateManyArgs) {
    return await this.prisma.billPackDetail.createMany(params);
  }

  async update(params: Prisma.BillPackDetailUpdateArgs) {
    return await this.prisma.billPackDetail.update(params);
  }

  async updateMany(params: Prisma.BillPackDetailUpdateManyArgs) {
    return await this.prisma.billPackDetail.updateMany(params);
  }

  async count(params: Prisma.BillPackDetailCountArgs) {
    return await this.prisma.billPackDetail.count(params);
  }

  async delete(params: Prisma.BillPackDetailDeleteArgs) {
    return await this.prisma.billPackDetail.delete(params);
  }

  async deleteMany(params: Prisma.BillPackDetailDeleteManyArgs) {
    return await this.prisma.billPackDetail.deleteMany(params);
  }
}
