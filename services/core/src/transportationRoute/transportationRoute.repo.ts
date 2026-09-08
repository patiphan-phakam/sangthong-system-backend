import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationRouteRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('transportationRoute product service');

  async findAll() {
    return await this.prisma.transportationRoute.findMany({});
  }

  async sql(sql: string) {
    return this.prisma.$queryRaw(Prisma.raw(sql));
  }

  async findFrist(params: Prisma.TransportationRouteFindFirstArgs) {
    return await this.prisma.transportationRoute.findFirst(params);
  }

  async findMany(params: Prisma.TransportationRouteFindManyArgs) {
    return await this.prisma.transportationRoute.findMany(params);
  }

  async create(params: Prisma.TransportationRouteCreateArgs) {
    return await this.prisma.transportationRoute.create(params);
  }

  async createMany(params: Prisma.TransportationRouteCreateManyArgs) {
    return await this.prisma.transportationRoute.createMany(params);
  }

  async update(params: Prisma.TransportationRouteUpdateArgs) {
    return await this.prisma.transportationRoute.update(params);
  }

  async updateMany(params: Prisma.TransportationRouteUpdateManyArgs) {
    return await this.prisma.transportationRoute.updateMany(params);
  }

  async count(params: Prisma.TransportationRouteCountArgs) {
    return await this.prisma.transportationRoute.count(params);
  }

  async delete(params: Prisma.TransportationRouteDeleteArgs) {
    return await this.prisma.transportationRoute.delete(params);
  }

  async deleteMany(params: Prisma.TransportationRouteDeleteManyArgs) {
    return await this.prisma.transportationRoute.deleteMany(params);
  }
}
