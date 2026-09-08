import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverCarRefuelRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverCarRefuel service');

  async findAll() {
    return await this.prisma.driverCarRefuel.findMany({});
  }

  async findFrist(params: Prisma.DriverCarRefuelFindFirstArgs) {
    return await this.prisma.driverCarRefuel.findFirst(params);
  }

  async findMany(params: Prisma.DriverCarRefuelFindManyArgs) {
    return await this.prisma.driverCarRefuel.findMany(params);
  }

  async create(params: Prisma.DriverCarRefuelCreateArgs) {
    return await this.prisma.driverCarRefuel.create(params);
  }

  async createMany(params: Prisma.DriverCarRefuelCreateManyArgs) {
    return await this.prisma.driverCarRefuel.createMany(params);
  }

  async update(params: Prisma.DriverCarRefuelUpdateArgs) {
    return await this.prisma.driverCarRefuel.update(params);
  }

  async updateMany(params: Prisma.DriverCarRefuelUpdateManyArgs) {
    return await this.prisma.driverCarRefuel.updateMany(params);
  }

  async count(params: Prisma.DriverCarRefuelCountArgs) {
    return await this.prisma.driverCarRefuel.count(params);
  }

  async delete(params: Prisma.DriverCarRefuelDeleteArgs) {
    return await this.prisma.driverCarRefuel.delete(params);
  }

  async deleteMany(params: Prisma.DriverCarRefuelDeleteManyArgs) {
    return await this.prisma.driverCarRefuel.deleteMany(params);
  }
}
