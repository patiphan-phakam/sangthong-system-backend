import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('frameDetail service');

  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }

  async findAll() {
    return await this.prisma.frameDetail.findMany({});
  }

  async findFrist(params: Prisma.FrameDetailFindFirstArgs) {
    return await this.prisma.frameDetail.findFirst(params);
  }

  async findMany(params: Prisma.FrameDetailFindManyArgs) {
    return await this.prisma.frameDetail.findMany(params);
  }

  async create(params: Prisma.FrameDetailCreateArgs) {
    return await this.prisma.frameDetail.create(params);
  }

  async createMany(params: Prisma.FrameDetailCreateManyArgs) {
    return await this.prisma.frameDetail.createMany(params);
  }

  async update(params: Prisma.FrameDetailUpdateArgs) {
    return await this.prisma.frameDetail.update(params);
  }

  async updateMany(params: Prisma.FrameDetailUpdateManyArgs) {
    return await this.prisma.frameDetail.updateMany(params);
  }

  async count(params: Prisma.FrameDetailCountArgs) {
    return await this.prisma.frameDetail.count(params);
  }

  async delete(params: Prisma.FrameDetailDeleteArgs) {
    return await this.prisma.frameDetail.delete(params);
  }

  async deleteMany(params: Prisma.FrameDetailDeleteManyArgs) {
    return await this.prisma.frameDetail.deleteMany(params);
  }
}
