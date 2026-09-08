import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CalendarUserRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('calendarUser service');

  async findAll() {
    return await this.prisma.calendarUser.findMany({});
  }

  async findFrist(params: Prisma.CalendarUserFindFirstArgs) {
    return await this.prisma.calendarUser.findFirst(params);
  }

  async findMany(params: Prisma.CalendarUserFindManyArgs) {
    return await this.prisma.calendarUser.findMany(params);
  }

  async create(params: Prisma.CalendarUserCreateArgs) {
    return await this.prisma.calendarUser.create(params);
  }

  async createMany(params: Prisma.CalendarUserCreateManyArgs) {
    return await this.prisma.calendarUser.createMany(params);
  }

  async update(params: Prisma.CalendarUserUpdateArgs) {
    return await this.prisma.calendarUser.update(params);
  }

  async updateMany(params: Prisma.CalendarUserUpdateManyArgs) {
    return await this.prisma.calendarUser.updateMany(params);
  }

  async count(params: Prisma.CalendarUserCountArgs) {
    return await this.prisma.calendarUser.count(params);
  }

  async delete(params: Prisma.CalendarUserDeleteArgs) {
    return await this.prisma.calendarUser.delete(params);
  }

  async deleteMany(params: Prisma.CalendarUserDeleteManyArgs) {
    return await this.prisma.calendarUser.deleteMany(params);
  }
}
