import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailBillImageRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverDetailBillImage service');

  async findAll() {
    return await this.prisma.driverDetailBillImage.findMany({});
  }

  async findFrist(params: Prisma.DriverDetailBillImageFindFirstArgs) {
    return await this.prisma.driverDetailBillImage.findFirst(params);
  }

  async findMany(params: Prisma.DriverDetailBillImageFindManyArgs) {
    return await this.prisma.driverDetailBillImage.findMany(params);
  }

  async create(params: Prisma.DriverDetailBillImageCreateArgs) {
    return await this.prisma.driverDetailBillImage.create(params);
  }

  async createMany(params: Prisma.DriverDetailBillImageCreateManyArgs) {
    return await this.prisma.driverDetailBillImage.createMany(params);
  }

  async update(params: Prisma.DriverDetailBillImageUpdateArgs) {
    return await this.prisma.driverDetailBillImage.update(params);
  }

  async updateMany(params: Prisma.DriverDetailBillImageUpdateManyArgs) {
    return await this.prisma.driverDetailBillImage.updateMany(params);
  }

  async count(params: Prisma.DriverDetailBillImageCountArgs) {
    return await this.prisma.driverDetailBillImage.count(params);
  }

  async delete(params: Prisma.DriverDetailBillImageDeleteArgs) {
    return await this.prisma.driverDetailBillImage.delete(params);
  }

  async deleteMany(params: Prisma.DriverDetailBillImageDeleteManyArgs) {
    return await this.prisma.driverDetailBillImage.deleteMany(params);
  }
}
