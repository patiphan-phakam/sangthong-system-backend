import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillSummaryRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billSummary service');

  async findAll() {
    return await this.prisma.billSummary.findMany({});
  }

  async findFrist(params: Prisma.BillSummaryFindFirstArgs) {
    return await this.prisma.billSummary.findFirst(params);
  }

  async findMany(params: Prisma.BillSummaryFindManyArgs) {
    return await this.prisma.billSummary.findMany(params);
  }

  async create(params: Prisma.BillSummaryCreateArgs) {
    return await this.prisma.billSummary.create(params);
  }

  async createMany(params: Prisma.BillSummaryCreateManyArgs) {
    return await this.prisma.billSummary.createMany(params);
  }

  async update(params: Prisma.BillSummaryUpdateArgs) {
    return await this.prisma.billSummary.update(params);
  }

  async updateMany(params: Prisma.BillSummaryUpdateManyArgs) {
    return await this.prisma.billSummary.updateMany(params);
  }

  async count(params: Prisma.BillSummaryCountArgs) {
    return await this.prisma.billSummary.count(params);
  }

  async delete(params: Prisma.BillSummaryDeleteArgs) {
    return await this.prisma.billSummary.delete(params);
  }

  async deleteMany(params: Prisma.BillSummaryDeleteManyArgs) {
    return await this.prisma.billSummary.deleteMany(params);
  }
}
