import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billDetail product service');

  async findAll() {
    return await this.prisma.billDetail.findMany({});
  }

  async findFrist(params: Prisma.BillDetailFindFirstArgs) {
    return await this.prisma.billDetail.findFirst(params);
  }

  async findMany(params: Prisma.BillDetailFindManyArgs) {
    return await this.prisma.billDetail.findMany(params);
  }

  async create(params: Prisma.BillDetailCreateArgs) {
    return await this.prisma.billDetail.create(params);
  }

  async createMany(params: Prisma.BillDetailCreateManyArgs) {
    return await this.prisma.billDetail.createMany(params);
  }

  async update(params: Prisma.BillDetailUpdateArgs) {
    return await this.prisma.billDetail.update(params);
  }

  async updateMany(params: Prisma.BillDetailUpdateManyArgs) {
    return await this.prisma.billDetail.updateMany(params);
  }

  async count(params: Prisma.BillDetailCountArgs) {
    return await this.prisma.billDetail.count(params);
  }

  async delete(params: Prisma.BillDetailDeleteArgs) {
    return await this.prisma.billDetail.delete(params);
  }

  async deleteMany(params: Prisma.BillDetailDeleteManyArgs) {
    return await this.prisma.billDetail.deleteMany(params);
  }

  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }
}
