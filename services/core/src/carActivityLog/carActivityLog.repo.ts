import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarActivityLogRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('role service');

  async findAll() {
    return await this.prisma.carActivityLog.findMany({});
  }

  async findFrist(params: Prisma.CarActivityLogFindFirstArgs) {
    return await this.prisma.carActivityLog.findFirst(params);
  }

  async findMany(params: Prisma.CarActivityLogFindManyArgs) {
    return await this.prisma.carActivityLog.findMany(params);
  }

  async create(params: Prisma.CarActivityLogCreateArgs) {
    return await this.prisma.carActivityLog.create(params);
  }

  async createMany(params: Prisma.CarActivityLogCreateManyArgs) {
    return await this.prisma.carActivityLog.createMany(params);
  }

  async update(params: Prisma.CarActivityLogUpdateArgs) {
    return await this.prisma.carActivityLog.update(params);
  }

  async updateMany(params: Prisma.CarActivityLogUpdateManyArgs) {
    return await this.prisma.carActivityLog.updateMany(params);
  }

  async count(params: Prisma.CarActivityLogCountArgs) {
    return await this.prisma.carActivityLog.count(params);
  }

  async delete(params: Prisma.CarActivityLogDeleteArgs) {
    return await this.prisma.carActivityLog.delete(params);
  }

  async deleteMany(params: Prisma.CarActivityLogDeleteManyArgs) {
    return await this.prisma.carActivityLog.deleteMany(params);
  }
}
