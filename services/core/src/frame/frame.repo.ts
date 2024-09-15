import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('frame service');

  async findAll() {
    return await this.prisma.frame.findMany({});
  }

  async findFrist(params: Prisma.FrameFindFirstArgs) {
    return await this.prisma.frame.findFirst(params);
  }

  async findMany(params: Prisma.FrameFindManyArgs) {
    return await this.prisma.frame.findMany(params);
  }

  async create(params: Prisma.FrameCreateArgs) {
    return await this.prisma.frame.create(params);
  }

  async createMany(params: Prisma.FrameCreateManyArgs) {
    return await this.prisma.frame.createMany(params);
  }

  async update(params: Prisma.FrameUpdateArgs) {
    return await this.prisma.frame.update(params);
  }

  async updateMany(params: Prisma.FrameUpdateManyArgs) {
    return await this.prisma.frame.updateMany(params);
  }

  async count(params: Prisma.FrameCountArgs) {
    return await this.prisma.frame.count(params);
  }

  async delete(params: Prisma.FrameDeleteArgs) {
    return await this.prisma.frame.delete(params);
  }

  async deleteMany(params: Prisma.FrameDeleteManyArgs) {
    return await this.prisma.frame.deleteMany(params);
  }
}
