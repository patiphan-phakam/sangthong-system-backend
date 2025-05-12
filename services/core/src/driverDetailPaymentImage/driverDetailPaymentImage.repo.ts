import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailPaymentImageRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverDetailPaymentImage service');

  async findAll() {
    return await this.prisma.driverDetailPaymentImage.findMany({});
  }

  async findFrist(params: Prisma.DriverDetailPaymentImageFindFirstArgs) {
    return await this.prisma.driverDetailPaymentImage.findFirst(params);
  }

  async findMany(params: Prisma.DriverDetailPaymentImageFindManyArgs) {
    return await this.prisma.driverDetailPaymentImage.findMany(params);
  }

  async create(params: Prisma.DriverDetailPaymentImageCreateArgs) {
    return await this.prisma.driverDetailPaymentImage.create(params);
  }

  async createMany(params: Prisma.DriverDetailPaymentImageCreateManyArgs) {
    return await this.prisma.driverDetailPaymentImage.createMany(params);
  }

  async update(params: Prisma.DriverDetailPaymentImageUpdateArgs) {
    return await this.prisma.driverDetailPaymentImage.update(params);
  }

  async updateMany(params: Prisma.DriverDetailPaymentImageUpdateManyArgs) {
    return await this.prisma.driverDetailPaymentImage.updateMany(params);
  }

  async count(params: Prisma.DriverDetailPaymentImageCountArgs) {
    return await this.prisma.driverDetailPaymentImage.count(params);
  }

  async delete(params: Prisma.DriverDetailPaymentImageDeleteArgs) {
    return await this.prisma.driverDetailPaymentImage.delete(params);
  }

  async deleteMany(params: Prisma.DriverDetailPaymentImageDeleteManyArgs) {
    return await this.prisma.driverDetailPaymentImage.deleteMany(params);
  }
}
