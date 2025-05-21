import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameLogRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('FrameLog product service');

  async findAll() {
    return await this.prisma.frameLog.findMany({});
  }

  async findFrist(params: Prisma.FrameLogFindFirstArgs) {
    return await this.prisma.frameLog.findFirst(params);
  }

  async findMany(params: Prisma.FrameLogFindManyArgs) {
    return await this.prisma.frameLog.findMany(params);
  }

  async create(params: Prisma.FrameLogCreateArgs) {
    return await this.prisma.frameLog.create(params);
  }

  async createMany(params: Prisma.FrameLogCreateManyArgs) {
    return await this.prisma.frameLog.createMany(params);
  }

  async update(params: Prisma.FrameLogUpdateArgs) {
    return await this.prisma.frameLog.update(params);
  }

  async updateMany(params: Prisma.FrameLogUpdateManyArgs) {
    return await this.prisma.frameLog.updateMany(params);
  }

  async count(params: Prisma.FrameLogCountArgs) {
    return await this.prisma.frameLog.count(params);
  }

  async delete(params: Prisma.FrameLogDeleteArgs) {
    return await this.prisma.frameLog.delete(params);
  }

  async deleteMany(params: Prisma.FrameLogDeleteManyArgs) {
    return await this.prisma.frameLog.deleteMany(params);
  }
}
