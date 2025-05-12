import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverDetail service');

  async findAll() {
    return await this.prisma.driverDetail.findMany({});
  }

  async findFrist(params: Prisma.DriverDetailFindFirstArgs) {
    return await this.prisma.driverDetail.findFirst(params);
  }

  async findMany(params: Prisma.DriverDetailFindManyArgs) {
    return await this.prisma.driverDetail.findMany(params);
  }

  async create(params: Prisma.DriverDetailCreateArgs) {
    return await this.prisma.driverDetail.create(params);
  }

  async createMany(params: Prisma.DriverDetailCreateManyArgs) {
    return await this.prisma.driverDetail.createMany(params);
  }

  async update(params: Prisma.DriverDetailUpdateArgs) {
    return await this.prisma.driverDetail.update(params);
  }

  async updateMany(params: Prisma.DriverDetailUpdateManyArgs) {
    return await this.prisma.driverDetail.updateMany(params);
  }

  async count(params: Prisma.DriverDetailCountArgs) {
    return await this.prisma.driverDetail.count(params);
  }

  async delete(params: Prisma.DriverDetailDeleteArgs) {
    return await this.prisma.driverDetail.delete(params);
  }

  async deleteMany(params: Prisma.DriverDetailDeleteManyArgs) {
    return await this.prisma.driverDetail.deleteMany(params);
  }
}
