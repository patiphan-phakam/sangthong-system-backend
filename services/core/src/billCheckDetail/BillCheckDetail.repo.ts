import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillCheckDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billCheckDetail product service');

  async findAll() {
    return await this.prisma.billCheckDetail.findMany({});
  }

  async findFrist(params: Prisma.BillCheckDetailFindFirstArgs) {
    return await this.prisma.billCheckDetail.findFirst(params);
  }

  async findMany(params: Prisma.BillCheckDetailFindManyArgs) {
    return await this.prisma.billCheckDetail.findMany(params);
  }

  async create(params: Prisma.BillCheckDetailCreateArgs) {
    return await this.prisma.billCheckDetail.create(params);
  }

  async createMany(params: Prisma.BillCheckDetailCreateManyArgs) {
    return await this.prisma.billCheckDetail.createMany(params);
  }

  async update(params: Prisma.BillCheckDetailUpdateArgs) {
    return await this.prisma.billCheckDetail.update(params);
  }

  async updateMany(params: Prisma.BillCheckDetailUpdateManyArgs) {
    return await this.prisma.billCheckDetail.updateMany(params);
  }

  async count(params: Prisma.BillCheckDetailCountArgs) {
    return await this.prisma.billCheckDetail.count(params);
  }

  async delete(params: Prisma.BillCheckDetailDeleteArgs) {
    return await this.prisma.billCheckDetail.delete(params);
  }

  async deleteMany(params: Prisma.BillCheckDetailDeleteManyArgs) {
    return await this.prisma.billCheckDetail.deleteMany(params);
  }
  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }
}
