import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportLogRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('TransportLog product service');

  async findAll() {
    return await this.prisma.transportLog.findMany({});
  }

  async findFrist(params: Prisma.TransportLogFindFirstArgs) {
    return await this.prisma.transportLog.findFirst(params);
  }

  async findMany(params: Prisma.TransportLogFindManyArgs) {
    return await this.prisma.transportLog.findMany(params);
  }

  async create(params: Prisma.TransportLogCreateArgs) {
    return await this.prisma.transportLog.create(params);
  }

  async createMany(params: Prisma.TransportLogCreateManyArgs) {
    return await this.prisma.transportLog.createMany(params);
  }

  async update(params: Prisma.TransportLogUpdateArgs) {
    return await this.prisma.transportLog.update(params);
  }

  async updateMany(params: Prisma.TransportLogUpdateManyArgs) {
    return await this.prisma.transportLog.updateMany(params);
  }

  async count(params: Prisma.TransportLogCountArgs) {
    return await this.prisma.transportLog.count(params);
  }

  async delete(params: Prisma.TransportLogDeleteArgs) {
    return await this.prisma.transportLog.delete(params);
  }

  async deleteMany(params: Prisma.TransportLogDeleteManyArgs) {
    return await this.prisma.transportLog.deleteMany(params);
  }
}
