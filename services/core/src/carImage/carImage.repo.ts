import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarImageRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('role service');

  async findAll() {
    return await this.prisma.carImage.findMany({});
  }

  async findFrist(params: Prisma.CarImageFindFirstArgs) {
    return await this.prisma.carImage.findFirst(params);
  }

  async findMany(params: Prisma.CarImageFindManyArgs) {
    return await this.prisma.carImage.findMany(params);
  }

  async create(params: Prisma.CarImageCreateArgs) {
    return await this.prisma.carImage.create(params);
  }

  async createMany(params: Prisma.CarImageCreateManyArgs) {
    return await this.prisma.carImage.createMany(params);
  }

  async update(params: Prisma.CarImageUpdateArgs) {
    return await this.prisma.carImage.update(params);
  }

  async updateMany(params: Prisma.CarImageUpdateManyArgs) {
    return await this.prisma.carImage.updateMany(params);
  }

  async count(params: Prisma.CarImageCountArgs) {
    return await this.prisma.carImage.count(params);
  }

  async delete(params: Prisma.CarImageDeleteArgs) {
    return await this.prisma.carImage.delete(params);
  }

  async deleteMany(params: Prisma.CarImageDeleteManyArgs) {
    return await this.prisma.carImage.deleteMany(params);
  }
}
