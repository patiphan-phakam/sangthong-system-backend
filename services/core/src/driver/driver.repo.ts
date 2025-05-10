import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driver service');

  async findAll() {
    return await this.prisma.driver.findMany({});
  }

  async findFrist(params: Prisma.DriverFindFirstArgs) {
    return await this.prisma.driver.findFirst(params);
  }

  async findMany(params: Prisma.DriverFindManyArgs) {
    return await this.prisma.driver.findMany(params);
  }

  async create(params: Prisma.DriverCreateArgs) {
    return await this.prisma.driver.create(params);
  }

  async createMany(params: Prisma.DriverCreateManyArgs) {
    return await this.prisma.driver.createMany(params);
  }

  async update(params: Prisma.DriverUpdateArgs) {
    return await this.prisma.driver.update(params);
  }

  async updateMany(params: Prisma.DriverUpdateManyArgs) {
    return await this.prisma.driver.updateMany(params);
  }

  async count(params: Prisma.DriverCountArgs) {
    return await this.prisma.driver.count(params);
  }

  async delete(params: Prisma.DriverDeleteArgs) {
    return await this.prisma.driver.delete(params);
  }

  async deleteMany(params: Prisma.DriverDeleteManyArgs) {
    return await this.prisma.driver.deleteMany(params);
  }
}
