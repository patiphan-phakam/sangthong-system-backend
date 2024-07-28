import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillLogRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billLog product service');

  async findAll() {
    return await this.prisma.billLog.findMany({});
  }

  async findFrist(params: Prisma.BillLogFindFirstArgs) {
    return await this.prisma.billLog.findFirst(params);
  }

  async findMany(params: Prisma.BillLogFindManyArgs) {
    return await this.prisma.billLog.findMany(params);
  }

  async create(params: Prisma.BillLogCreateArgs) {
    return await this.prisma.billLog.create(params);
  }

  async createMany(params: Prisma.BillLogCreateManyArgs) {
    return await this.prisma.billLog.createMany(params);
  }

  async update(params: Prisma.BillLogUpdateArgs) {
    return await this.prisma.billLog.update(params);
  }

  async updateMany(params: Prisma.BillLogUpdateManyArgs) {
    return await this.prisma.billLog.updateMany(params);
  }

  async count(params: Prisma.BillLogCountArgs) {
    return await this.prisma.billLog.count(params);
  }

  async delete(params: Prisma.BillLogDeleteArgs) {
    return await this.prisma.billLog.delete(params);
  }

  async deleteMany(params: Prisma.BillLogDeleteManyArgs) {
    return await this.prisma.billLog.deleteMany(params);
  }
}
