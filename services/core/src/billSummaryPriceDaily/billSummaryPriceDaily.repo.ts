import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillSummaryPriceDailyRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billSummaryPriceDaily service');

  async findAll() {
    return await this.prisma.billSummaryPriceDaily.findMany({});
  }

  async findFrist(params: Prisma.BillSummaryPriceDailyFindFirstArgs) {
    return await this.prisma.billSummaryPriceDaily.findFirst(params);
  }

  async findMany(params: Prisma.BillSummaryPriceDailyFindManyArgs) {
    return await this.prisma.billSummaryPriceDaily.findMany(params);
  }

  async create(params: Prisma.BillSummaryPriceDailyCreateArgs) {
    return await this.prisma.billSummaryPriceDaily.create(params);
  }

  async createMany(params: Prisma.BillSummaryPriceDailyCreateManyArgs) {
    return await this.prisma.billSummaryPriceDaily.createMany(params);
  }

  async update(params: Prisma.BillSummaryPriceDailyUpdateArgs) {
    return await this.prisma.billSummaryPriceDaily.update(params);
  }

  async updateMany(params: Prisma.BillSummaryPriceDailyUpdateManyArgs) {
    return await this.prisma.billSummaryPriceDaily.updateMany(params);
  }

  async count(params: Prisma.BillSummaryPriceDailyCountArgs) {
    return await this.prisma.billSummaryPriceDaily.count(params);
  }

  async delete(params: Prisma.BillSummaryPriceDailyDeleteArgs) {
    return await this.prisma.billSummaryPriceDaily.delete(params);
  }

  async deleteMany(params: Prisma.BillSummaryPriceDailyDeleteManyArgs) {
    return await this.prisma.billSummaryPriceDaily.deleteMany(params);
  }
}
