import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationLineRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('transportationLine service');

  async findAll() {
    return await this.prisma.transportationLine.findMany({});
  }

  async findFrist(params: Prisma.TransportationLineFindFirstArgs) {
    return await this.prisma.transportationLine.findFirst(params);
  }

  async findMany(params: Prisma.TransportationLineFindManyArgs) {
    return await this.prisma.transportationLine.findMany(params);
  }

  async create(params: Prisma.TransportationLineCreateArgs) {
    return await this.prisma.transportationLine.create(params);
  }

  async createMany(params: Prisma.TransportationLineCreateManyArgs) {
    return await this.prisma.transportationLine.createMany(params);
  }

  async update(params: Prisma.TransportationLineUpdateArgs) {
    return await this.prisma.transportationLine.update(params);
  }

  async updateMany(params: Prisma.TransportationLineUpdateManyArgs) {
    return await this.prisma.transportationLine.updateMany(params);
  }

  async count(params: Prisma.TransportationLineCountArgs) {
    return await this.prisma.transportationLine.count(params);
  }

  async delete(params: Prisma.TransportationLineDeleteArgs) {
    return await this.prisma.transportationLine.delete(params);
  }

  async deleteMany(params: Prisma.TransportationLineDeleteManyArgs) {
    return await this.prisma.transportationLine.deleteMany(params);
  }
}
