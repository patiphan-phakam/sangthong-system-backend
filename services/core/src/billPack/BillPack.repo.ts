import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillPackRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billPack product service');

  async findAll() {
    return await this.prisma.billPack.findMany({});
  }

  async findFrist(params: Prisma.BillPackFindFirstArgs) {
    return await this.prisma.billPack.findFirst(params);
  }

  async findMany(params: Prisma.BillPackFindManyArgs) {
    return await this.prisma.billPack.findMany(params);
  }

  async create(params: Prisma.BillPackCreateArgs) {
    return await this.prisma.billPack.create(params);
  }

  async createMany(params: Prisma.BillPackCreateManyArgs) {
    return await this.prisma.billPack.createMany(params);
  }

  async update(params: Prisma.BillPackUpdateArgs) {
    return await this.prisma.billPack.update(params);
  }

  async updateMany(params: Prisma.BillPackUpdateManyArgs) {
    return await this.prisma.billPack.updateMany(params);
  }

  async count(params: Prisma.BillPackCountArgs) {
    return await this.prisma.billPack.count(params);
  }

  async delete(params: Prisma.BillPackDeleteArgs) {
    return await this.prisma.billPack.delete(params);
  }

  async deleteMany(params: Prisma.BillPackDeleteManyArgs) {
    return await this.prisma.billPack.deleteMany(params);
  }
}
