import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverCarImageRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverCarImage service');

  async findAll() {
    return await this.prisma.driverCarImage.findMany({});
  }

  async findFrist(params: Prisma.DriverCarImageFindFirstArgs) {
    return await this.prisma.driverCarImage.findFirst(params);
  }

  async findMany(params: Prisma.DriverCarImageFindManyArgs) {
    return await this.prisma.driverCarImage.findMany(params);
  }

  async create(params: Prisma.DriverCarImageCreateArgs) {
    return await this.prisma.driverCarImage.create(params);
  }

  async createMany(params: Prisma.DriverCarImageCreateManyArgs) {
    return await this.prisma.driverCarImage.createMany(params);
  }

  async update(params: Prisma.DriverCarImageUpdateArgs) {
    return await this.prisma.driverCarImage.update(params);
  }

  async updateMany(params: Prisma.DriverCarImageUpdateManyArgs) {
    return await this.prisma.driverCarImage.updateMany(params);
  }

  async count(params: Prisma.DriverCarImageCountArgs) {
    return await this.prisma.driverCarImage.count(params);
  }

  async delete(params: Prisma.DriverCarImageDeleteArgs) {
    return await this.prisma.driverCarImage.delete(params);
  }

  async deleteMany(params: Prisma.DriverCarImageDeleteManyArgs) {
    return await this.prisma.driverCarImage.deleteMany(params);
  }
}
