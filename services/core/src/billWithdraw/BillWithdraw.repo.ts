import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillWithdrawRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billWithdraw product service');

  async findAll() {
    return await this.prisma.billWithdraw.findMany({});
  }

  async findFrist(params: Prisma.BillWithdrawFindFirstArgs) {
    return await this.prisma.billWithdraw.findFirst(params);
  }

  async findMany(params: Prisma.BillWithdrawFindManyArgs) {
    return await this.prisma.billWithdraw.findMany(params);
  }

  async create(params: Prisma.BillWithdrawCreateArgs) {
    return await this.prisma.billWithdraw.create(params);
  }

  async createMany(params: Prisma.BillWithdrawCreateManyArgs) {
    return await this.prisma.billWithdraw.createMany(params);
  }

  async update(params: Prisma.BillWithdrawUpdateArgs) {
    return await this.prisma.billWithdraw.update(params);
  }

  async updateMany(params: Prisma.BillWithdrawUpdateManyArgs) {
    return await this.prisma.billWithdraw.updateMany(params);
  }

  async count(params: Prisma.BillWithdrawCountArgs) {
    return await this.prisma.billWithdraw.count(params);
  }

  async delete(params: Prisma.BillWithdrawDeleteArgs) {
    return await this.prisma.billWithdraw.delete(params);
  }

  async deleteMany(params: Prisma.BillWithdrawDeleteManyArgs) {
    return await this.prisma.billWithdraw.deleteMany(params);
  }

  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }
}
