import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillLogActionRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billLogAction product service');

  async findAll() {
    return await this.prisma.billLogAction.findMany({});
  }

  async findFrist(params: Prisma.BillLogActionFindFirstArgs) {
    return await this.prisma.billLogAction.findFirst(params);
  }

  async findMany(params: Prisma.BillLogActionFindManyArgs) {
    return await this.prisma.billLogAction.findMany(params);
  }

  async create(params: Prisma.BillLogActionCreateArgs) {
    return await this.prisma.billLogAction.create(params);
  }

  async createMany(params: Prisma.BillLogActionCreateManyArgs) {
    return await this.prisma.billLogAction.createMany(params);
  }

  async update(params: Prisma.BillLogActionUpdateArgs) {
    return await this.prisma.billLogAction.update(params);
  }

  async updateMany(params: Prisma.BillLogActionUpdateManyArgs) {
    return await this.prisma.billLogAction.updateMany(params);
  }

  async count(params: Prisma.BillLogActionCountArgs) {
    return await this.prisma.billLogAction.count(params);
  }

  async delete(params: Prisma.BillLogActionDeleteArgs) {
    return await this.prisma.billLogAction.delete(params);
  }

  async deleteMany(params: Prisma.BillLogActionDeleteManyArgs) {
    return await this.prisma.billLogAction.deleteMany(params);
  }
}
