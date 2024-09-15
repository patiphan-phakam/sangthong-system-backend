import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameBillImagesRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('frameBillImages service');

  async findAll() {
    return await this.prisma.frameBillImages.findMany({});
  }

  async findFrist(params: Prisma.FrameBillImagesFindFirstArgs) {
    return await this.prisma.frameBillImages.findFirst(params);
  }

  async findMany(params: Prisma.FrameBillImagesFindManyArgs) {
    return await this.prisma.frameBillImages.findMany(params);
  }

  async create(params: Prisma.FrameBillImagesCreateArgs) {
    return await this.prisma.frameBillImages.create(params);
  }

  async createMany(params: Prisma.FrameBillImagesCreateManyArgs) {
    return await this.prisma.frameBillImages.createMany(params);
  }

  async update(params: Prisma.FrameBillImagesUpdateArgs) {
    return await this.prisma.frameBillImages.update(params);
  }

  async updateMany(params: Prisma.FrameBillImagesUpdateManyArgs) {
    return await this.prisma.frameBillImages.updateMany(params);
  }

  async count(params: Prisma.FrameBillImagesCountArgs) {
    return await this.prisma.frameBillImages.count(params);
  }

  async delete(params: Prisma.FrameBillImagesDeleteArgs) {
    return await this.prisma.frameBillImages.delete(params);
  }

  async deleteMany(params: Prisma.FrameBillImagesDeleteManyArgs) {
    return await this.prisma.frameBillImages.deleteMany(params);
  }
}
