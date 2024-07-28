import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillWithdrawDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billWithdrawDetail product service');

  async findAll() {
    return await this.prisma.billWithdrawDetail.findMany({});
  }

  async findFrist(params: Prisma.BillWithdrawDetailFindFirstArgs) {
    return await this.prisma.billWithdrawDetail.findFirst(params);
  }

  async findMany(params: Prisma.BillWithdrawDetailFindManyArgs) {
    return await this.prisma.billWithdrawDetail.findMany(params);
  }

  async create(params: Prisma.BillWithdrawDetailCreateArgs) {
    return await this.prisma.billWithdrawDetail.create(params);
  }

  async createMany(params: Prisma.BillWithdrawDetailCreateManyArgs) {
    return await this.prisma.billWithdrawDetail.createMany(params);
  }

  async update(params: Prisma.BillWithdrawDetailUpdateArgs) {
    return await this.prisma.billWithdrawDetail.update(params);
  }

  async updateMany(params: Prisma.BillWithdrawDetailUpdateManyArgs) {
    return await this.prisma.billWithdrawDetail.updateMany(params);
  }

  async count(params: Prisma.BillWithdrawDetailCountArgs) {
    return await this.prisma.billWithdrawDetail.count(params);
  }

  async delete(params: Prisma.BillWithdrawDetailDeleteArgs) {
    return await this.prisma.billWithdrawDetail.delete(params);
  }

  async deleteMany(params: Prisma.BillWithdrawDetailDeleteManyArgs) {
    return await this.prisma.billWithdrawDetail.deleteMany(params);
  }

  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }
}
