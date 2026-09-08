import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverCalendarRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('driverCalendar service');

  async findAll() {
    return await this.prisma.driverCalendar.findMany({});
  }

  async findFrist(params: Prisma.DriverCalendarFindFirstArgs) {
    return await this.prisma.driverCalendar.findFirst(params);
  }

  async findMany(params: Prisma.DriverCalendarFindManyArgs) {
    return await this.prisma.driverCalendar.findMany(params);
  }

  async create(params: Prisma.DriverCalendarCreateArgs) {
    return await this.prisma.driverCalendar.create(params);
  }

  async createMany(params: Prisma.DriverCalendarCreateManyArgs) {
    return await this.prisma.driverCalendar.createMany(params);
  }

  async update(params: Prisma.DriverCalendarUpdateArgs) {
    return await this.prisma.driverCalendar.update(params);
  }

  async updateMany(params: Prisma.DriverCalendarUpdateManyArgs) {
    return await this.prisma.driverCalendar.updateMany(params);
  }

  async count(params: Prisma.DriverCalendarCountArgs) {
    return await this.prisma.driverCalendar.count(params);
  }

  async delete(params: Prisma.DriverCalendarDeleteArgs) {
    return await this.prisma.driverCalendar.delete(params);
  }

  async deleteMany(params: Prisma.DriverCalendarDeleteManyArgs) {
    return await this.prisma.driverCalendar.deleteMany(params);
  }
}
