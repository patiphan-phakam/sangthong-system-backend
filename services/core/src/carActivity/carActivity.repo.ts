import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarActivityRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('role service');

  async findAll() {
    return await this.prisma.carActivity.findMany({});
  }

  async findFrist(params: Prisma.CarActivityFindFirstArgs) {
    return await this.prisma.carActivity.findFirst(params);
  }

  async findMany(params: Prisma.CarActivityFindManyArgs) {
    return await this.prisma.carActivity.findMany(params);
  }

  async create(params: Prisma.CarActivityCreateArgs) {
    return await this.prisma.carActivity.create(params);
  }

  async createMany(params: Prisma.CarActivityCreateManyArgs) {
    return await this.prisma.carActivity.createMany(params);
  }

  async update(params: Prisma.CarActivityUpdateArgs) {
    return await this.prisma.carActivity.update(params);
  }

  async updateMany(params: Prisma.CarActivityUpdateManyArgs) {
    return await this.prisma.carActivity.updateMany(params);
  }

  async count(params: Prisma.CarActivityCountArgs) {
    return await this.prisma.carActivity.count(params);
  }

  async delete(params: Prisma.CarActivityDeleteArgs) {
    return await this.prisma.carActivity.delete(params);
  }

  async deleteMany(params: Prisma.CarActivityDeleteManyArgs) {
    return await this.prisma.carActivity.deleteMany(params);
  }
}
