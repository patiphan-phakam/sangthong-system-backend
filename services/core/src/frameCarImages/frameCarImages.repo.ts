import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameCarImagesRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('frameCarImages service');

  async findAll() {
    return await this.prisma.frameCarImages.findMany({});
  }

  async findFrist(params: Prisma.FrameCarImagesFindFirstArgs) {
    return await this.prisma.frameCarImages.findFirst(params);
  }

  async findMany(params: Prisma.FrameCarImagesFindManyArgs) {
    return await this.prisma.frameCarImages.findMany(params);
  }

  async create(params: Prisma.FrameCarImagesCreateArgs) {
    return await this.prisma.frameCarImages.create(params);
  }

  async createMany(params: Prisma.FrameCarImagesCreateManyArgs) {
    return await this.prisma.frameCarImages.createMany(params);
  }

  async update(params: Prisma.FrameCarImagesUpdateArgs) {
    return await this.prisma.frameCarImages.update(params);
  }

  async updateMany(params: Prisma.FrameCarImagesUpdateManyArgs) {
    return await this.prisma.frameCarImages.updateMany(params);
  }

  async count(params: Prisma.FrameCarImagesCountArgs) {
    return await this.prisma.frameCarImages.count(params);
  }

  async delete(params: Prisma.FrameCarImagesDeleteArgs) {
    return await this.prisma.frameCarImages.delete(params);
  }

  async deleteMany(params: Prisma.FrameCarImagesDeleteManyArgs) {
    return await this.prisma.frameCarImages.deleteMany(params);
  }
}
