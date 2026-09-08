import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationRouteDetailRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('transportationRouteDetail product service');

  async findAll() {
    return await this.prisma.transportationRouteDetail.findMany({});
  }

  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }

  async findFrist(params: Prisma.TransportationRouteDetailFindFirstArgs) {
    return await this.prisma.transportationRouteDetail.findFirst(params);
  }

  async findMany(params: Prisma.TransportationRouteDetailFindManyArgs) {
    return await this.prisma.transportationRouteDetail.findMany(params);
  }

  async create(params: Prisma.TransportationRouteDetailCreateArgs) {
    return await this.prisma.transportationRouteDetail.create(params);
  }

  async createMany(params: Prisma.TransportationRouteDetailCreateManyArgs) {
    return await this.prisma.transportationRouteDetail.createMany(params);
  }

  async update(params: Prisma.TransportationRouteDetailUpdateArgs) {
    return await this.prisma.transportationRouteDetail.update(params);
  }

  async updateMany(params: Prisma.TransportationRouteDetailUpdateManyArgs) {
    return await this.prisma.transportationRouteDetail.updateMany(params);
  }

  async count(params: Prisma.TransportationRouteDetailCountArgs) {
    return await this.prisma.transportationRouteDetail.count(params);
  }

  async delete(params: Prisma.TransportationRouteDetailDeleteArgs) {
    return await this.prisma.transportationRouteDetail.delete(params);
  }

  async deleteMany(params: Prisma.TransportationRouteDetailDeleteManyArgs) {
    return await this.prisma.transportationRouteDetail.deleteMany(params);
  }
}
