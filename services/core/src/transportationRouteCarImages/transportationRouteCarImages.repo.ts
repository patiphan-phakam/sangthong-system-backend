import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationRouteCarImagesRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('transportationRouteCarImages product service');

  async findAll() {
    return await this.prisma.transportationRouteCarImages.findMany({});
  }

  async findFrist(params: Prisma.TransportationRouteCarImagesFindFirstArgs) {
    return await this.prisma.transportationRouteCarImages.findFirst(params);
  }

  async findMany(params: Prisma.TransportationRouteCarImagesFindManyArgs) {
    return await this.prisma.transportationRouteCarImages.findMany(params);
  }

  async create(params: Prisma.TransportationRouteCarImagesCreateArgs) {
    return await this.prisma.transportationRouteCarImages.create(params);
  }

  async createMany(params: Prisma.TransportationRouteCarImagesCreateManyArgs) {
    return await this.prisma.transportationRouteCarImages.createMany(params);
  }

  async update(params: Prisma.TransportationRouteCarImagesUpdateArgs) {
    return await this.prisma.transportationRouteCarImages.update(params);
  }

  async updateMany(params: Prisma.TransportationRouteCarImagesUpdateManyArgs) {
    return await this.prisma.transportationRouteCarImages.updateMany(params);
  }

  async count(params: Prisma.TransportationRouteCarImagesCountArgs) {
    return await this.prisma.transportationRouteCarImages.count(params);
  }

  async delete(params: Prisma.TransportationRouteCarImagesDeleteArgs) {
    return await this.prisma.transportationRouteCarImages.delete(params);
  }

  async deleteMany(params: Prisma.TransportationRouteCarImagesDeleteManyArgs) {
    return await this.prisma.transportationRouteCarImages.deleteMany(params);
  }
}
