import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillPackImagesRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('billPackImages product service');

  async findAll() {
    return await this.prisma.billPackImages.findMany({});
  }

  async findFrist(params: Prisma.BillPackImagesFindFirstArgs) {
    return await this.prisma.billPackImages.findFirst(params);
  }

  async findMany(params: Prisma.BillPackImagesFindManyArgs) {
    return await this.prisma.billPackImages.findMany(params);
  }

  async create(params: Prisma.BillPackImagesCreateArgs) {
    return await this.prisma.billPackImages.create(params);
  }

  async createMany(params: Prisma.BillPackImagesCreateManyArgs) {
    return await this.prisma.billPackImages.createMany(params);
  }

  async update(params: Prisma.BillPackImagesUpdateArgs) {
    return await this.prisma.billPackImages.update(params);
  }

  async updateMany(params: Prisma.BillPackImagesUpdateManyArgs) {
    return await this.prisma.billPackImages.updateMany(params);
  }

  async count(params: Prisma.BillPackImagesCountArgs) {
    return await this.prisma.billPackImages.count(params);
  }

  async delete(params: Prisma.BillPackImagesDeleteArgs) {
    return await this.prisma.billPackImages.delete(params);
  }

  async deleteMany(params: Prisma.BillPackImagesDeleteManyArgs) {
    return await this.prisma.billPackImages.deleteMany(params);
  }
}
