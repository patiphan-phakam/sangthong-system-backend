import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillCheckRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billCheck product service');

  async findAll() {
    return await this.prisma.billCheck.findMany({});
  }

  async findFrist(params: Prisma.BillCheckFindFirstArgs) {
    return await this.prisma.billCheck.findFirst(params);
  }

  async findMany(params: Prisma.BillCheckFindManyArgs) {
    return await this.prisma.billCheck.findMany(params);
  }

  async create(params: Prisma.BillCheckCreateArgs) {
    return await this.prisma.billCheck.create(params);
  }

  async createMany(params: Prisma.BillCheckCreateManyArgs) {
    return await this.prisma.billCheck.createMany(params);
  }

  async update(params: Prisma.BillCheckUpdateArgs) {
    return await this.prisma.billCheck.update(params);
  }

  async updateMany(params: Prisma.BillCheckUpdateManyArgs) {
    return await this.prisma.billCheck.updateMany(params);
  }

  async count(params: Prisma.BillCheckCountArgs) {
    return await this.prisma.billCheck.count(params);
  }

  async delete(params: Prisma.BillCheckDeleteArgs) {
    return await this.prisma.billCheck.delete(params);
  }

  async deleteMany(params: Prisma.BillCheckDeleteManyArgs) {
    return await this.prisma.billCheck.deleteMany(params);
  }
}
