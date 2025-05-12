import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverLogRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverLog service');

  async findAll() {
    return await this.prisma.driverLog.findMany({});
  }

  async findFrist(params: Prisma.DriverLogFindFirstArgs) {
    return await this.prisma.driverLog.findFirst(params);
  }

  async findMany(params: Prisma.DriverLogFindManyArgs) {
    return await this.prisma.driverLog.findMany(params);
  }

  async create(params: Prisma.DriverLogCreateArgs) {
    return await this.prisma.driverLog.create(params);
  }

  async createMany(params: Prisma.DriverLogCreateManyArgs) {
    return await this.prisma.driverLog.createMany(params);
  }

  async update(params: Prisma.DriverLogUpdateArgs) {
    return await this.prisma.driverLog.update(params);
  }

  async updateMany(params: Prisma.DriverLogUpdateManyArgs) {
    return await this.prisma.driverLog.updateMany(params);
  }

  async count(params: Prisma.DriverLogCountArgs) {
    return await this.prisma.driverLog.count(params);
  }

  async delete(params: Prisma.DriverLogDeleteArgs) {
    return await this.prisma.driverLog.delete(params);
  }

  async deleteMany(params: Prisma.DriverLogDeleteManyArgs) {
    return await this.prisma.driverLog.deleteMany(params);
  }
}
