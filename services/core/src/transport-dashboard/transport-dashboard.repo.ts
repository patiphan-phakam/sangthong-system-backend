import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportDashboardRepo {
  constructor(private readonly prisma: PrismaService) {}


  async findAll() {
    return await this.prisma.tranSportDashboard.findMany({});
  }

  async findFrist(params: Prisma.TranSportDashboardFindFirstArgs) {
    return await this.prisma.tranSportDashboard.findFirst(params);
  }

  async findMany(params: Prisma.TranSportDashboardFindManyArgs) {
    return await this.prisma.tranSportDashboard.findMany(params);
  }

  async create(params: Prisma.TranSportDashboardCreateArgs) {
    return await this.prisma.tranSportDashboard.create(params);
  }

  async createMany(params: Prisma.TranSportDashboardCreateManyArgs) {
    return await this.prisma.tranSportDashboard.createMany(params);
  }

  async update(params: Prisma.TranSportDashboardUpdateArgs) {
    return await this.prisma.tranSportDashboard.update(params);
  }

  async updateMany(params: Prisma.TranSportDashboardUpdateManyArgs) {
    return await this.prisma.tranSportDashboard.updateMany(params);
  }

  async count(params: Prisma.TranSportDashboardCountArgs) {
    return await this.prisma.tranSportDashboard.count(params);
  }

  async delete(params: Prisma.TranSportDashboardDeleteArgs) {
    return await this.prisma.tranSportDashboard.delete(params);
  }

  async deleteMany(params: Prisma.TranSportDashboardDeleteManyArgs) {
    return await this.prisma.tranSportDashboard.deleteMany(params);
  }
}
