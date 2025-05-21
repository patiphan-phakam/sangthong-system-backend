import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CalendarUserMapRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('calendarUserMap service');

  async findAll() {
    return await this.prisma.calendarUserMap.findMany({});
  }

  async findFrist(params: Prisma.CalendarUserMapFindFirstArgs) {
    return await this.prisma.calendarUserMap.findFirst(params);
  }

  async findMany(params: Prisma.CalendarUserMapFindManyArgs) {
    return await this.prisma.calendarUserMap.findMany(params);
  }

  async create(params: Prisma.CalendarUserMapCreateArgs) {
    return await this.prisma.calendarUserMap.create(params);
  }

  async createMany(params: Prisma.CalendarUserMapCreateManyArgs) {
    return await this.prisma.calendarUserMap.createMany(params);
  }

  async update(params: Prisma.CalendarUserMapUpdateArgs) {
    return await this.prisma.calendarUserMap.update(params);
  }

  async updateMany(params: Prisma.CalendarUserMapUpdateManyArgs) {
    return await this.prisma.calendarUserMap.updateMany(params);
  }

  async count(params: Prisma.CalendarUserMapCountArgs) {
    return await this.prisma.calendarUserMap.count(params);
  }

  async delete(params: Prisma.CalendarUserMapDeleteArgs) {
    return await this.prisma.calendarUserMap.delete(params);
  }

  async deleteMany(params: Prisma.CalendarUserMapDeleteManyArgs) {
    return await this.prisma.calendarUserMap.deleteMany(params);
  }
}
