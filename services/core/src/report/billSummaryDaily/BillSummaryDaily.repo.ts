import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillSummaryDailyRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billSummaryDaily service');

  async findAll() {
    return await this.prisma.billSummaryDaily.findMany({});
  }

  async findFrist(params: Prisma.BillSummaryDailyFindFirstArgs) {
    return await this.prisma.billSummaryDaily.findFirst(params);
  }

  async findMany(params: Prisma.BillSummaryDailyFindManyArgs) {
    return await this.prisma.billSummaryDaily.findMany(params);
  }

  async create(params: Prisma.BillSummaryDailyCreateArgs) {
    return await this.prisma.billSummaryDaily.create(params);
  }

  async createMany(params: Prisma.BillSummaryDailyCreateManyArgs) {
    return await this.prisma.billSummaryDaily.createMany(params);
  }

  async update(params: Prisma.BillSummaryDailyUpdateArgs) {
    return await this.prisma.billSummaryDaily.update(params);
  }

  async updateMany(params: Prisma.BillSummaryDailyUpdateManyArgs) {
    return await this.prisma.billSummaryDaily.updateMany(params);
  }

  async count(params: Prisma.BillSummaryDailyCountArgs) {
    return await this.prisma.billSummaryDaily.count(params);
  }

  async delete(params: Prisma.BillSummaryDailyDeleteArgs) {
    return await this.prisma.billSummaryDaily.delete(params);
  }

  async deleteMany(params: Prisma.BillSummaryDailyDeleteManyArgs) {
    return await this.prisma.billSummaryDaily.deleteMany(params);
  }
}
