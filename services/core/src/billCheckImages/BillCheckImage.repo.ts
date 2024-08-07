import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillCheckImagesRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billCheckImages product service');

  async findAll() {
    return await this.prisma.billCheckImages.findMany({});
  }

  async findFrist(params: Prisma.BillCheckImagesFindFirstArgs) {
    return await this.prisma.billCheckImages.findFirst(params);
  }

  async findMany(params: Prisma.BillCheckImagesFindManyArgs) {
    return await this.prisma.billCheckImages.findMany(params);
  }

  async create(params: Prisma.BillCheckImagesCreateArgs) {
    return await this.prisma.billCheckImages.create(params);
  }

  async createMany(params: Prisma.BillCheckImagesCreateManyArgs) {
    return await this.prisma.billCheckImages.createMany(params);
  }

  async update(params: Prisma.BillCheckImagesUpdateArgs) {
    return await this.prisma.billCheckImages.update(params);
  }

  async updateMany(params: Prisma.BillCheckImagesUpdateManyArgs) {
    return await this.prisma.billCheckImages.updateMany(params);
  }

  async count(params: Prisma.BillCheckImagesCountArgs) {
    return await this.prisma.billCheckImages.count(params);
  }

  async delete(params: Prisma.BillCheckImagesDeleteArgs) {
    return await this.prisma.billCheckImages.delete(params);
  }

  async deleteMany(params: Prisma.BillCheckImagesDeleteManyArgs) {
    return await this.prisma.billCheckImages.deleteMany(params);
  }
}
