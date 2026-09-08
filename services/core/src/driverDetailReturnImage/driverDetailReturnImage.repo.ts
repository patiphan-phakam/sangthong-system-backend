import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailReturnImageRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverDetailReturnImage service');

  async findAll() {
    return await this.prisma.driverDetailReturnImage.findMany({});
  }

  async findFrist(params: Prisma.DriverDetailReturnImageFindFirstArgs) {
    return await this.prisma.driverDetailReturnImage.findFirst(params);
  }

  async findMany(params: Prisma.DriverDetailReturnImageFindManyArgs) {
    return await this.prisma.driverDetailReturnImage.findMany(params);
  }

  async create(params: Prisma.DriverDetailReturnImageCreateArgs) {
    return await this.prisma.driverDetailReturnImage.create(params);
  }

  async createMany(params: Prisma.DriverDetailReturnImageCreateManyArgs) {
    return await this.prisma.driverDetailReturnImage.createMany(params);
  }

  async update(params: Prisma.DriverDetailReturnImageUpdateArgs) {
    return await this.prisma.driverDetailReturnImage.update(params);
  }

  async updateMany(params: Prisma.DriverDetailReturnImageUpdateManyArgs) {
    return await this.prisma.driverDetailReturnImage.updateMany(params);
  }

  async count(params: Prisma.DriverDetailReturnImageCountArgs) {
    return await this.prisma.driverDetailReturnImage.count(params);
  }

  async delete(params: Prisma.DriverDetailReturnImageDeleteArgs) {
    return await this.prisma.driverDetailReturnImage.delete(params);
  }

  async deleteMany(params: Prisma.DriverDetailReturnImageDeleteManyArgs) {
    return await this.prisma.driverDetailReturnImage.deleteMany(params);
  }
}
