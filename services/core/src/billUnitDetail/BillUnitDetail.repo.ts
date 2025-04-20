import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillUnitDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billUnitDetail product service');

  async findAll() {
    return await this.prisma.billUnitDetail.findMany({});
  }

  async findFrist(params: Prisma.BillUnitDetailFindFirstArgs) {
    return await this.prisma.billUnitDetail.findFirst(params);
  }

  async findMany(params: Prisma.BillUnitDetailFindManyArgs) {
    return await this.prisma.billUnitDetail.findMany(params);
  }

  async create(params: Prisma.BillUnitDetailCreateArgs) {
    return await this.prisma.billUnitDetail.create(params);
  }

  async createMany(params: Prisma.BillUnitDetailCreateManyArgs) {
    return await this.prisma.billUnitDetail.createMany(params);
  }

  async update(params: Prisma.BillUnitDetailUpdateArgs) {
    return await this.prisma.billUnitDetail.update(params);
  }

  async updateMany(params: Prisma.BillUnitDetailUpdateManyArgs) {
    return await this.prisma.billUnitDetail.updateMany(params);
  }

  async count(params: Prisma.BillUnitDetailCountArgs) {
    return await this.prisma.billUnitDetail.count(params);
  }

  async delete(params: Prisma.BillUnitDetailDeleteArgs) {
    return await this.prisma.billUnitDetail.delete(params);
  }

  async deleteMany(params: Prisma.BillUnitDetailDeleteManyArgs) {
    return await this.prisma.billUnitDetail.deleteMany(params);
  }

  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }
}
