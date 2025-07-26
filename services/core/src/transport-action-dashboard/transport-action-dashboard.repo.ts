import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportActionDashboardRepo {
  constructor(private readonly prisma: PrismaService) {}


  async findAll() {
    return await this.prisma.transportActionDashboard.findMany({});
  }

  async findFrist(params: Prisma.TransportActionDashboardFindFirstArgs) {
    return await this.prisma.transportActionDashboard.findFirst(params);
  }

  async findMany(params: Prisma.TransportActionDashboardFindManyArgs) {
    return await this.prisma.transportActionDashboard.findMany(params);
  }

  async create(params: Prisma.TransportActionDashboardCreateArgs) {
    return await this.prisma.transportActionDashboard.create(params);
  }

  async createMany(params: Prisma.TransportActionDashboardCreateManyArgs) {
    return await this.prisma.transportActionDashboard.createMany(params);
  }

  async update(params: Prisma.TransportActionDashboardUpdateArgs) {
    return await this.prisma.transportActionDashboard.update(params);
  }

  async updateMany(params: Prisma.TransportActionDashboardUpdateManyArgs) {
    return await this.prisma.transportActionDashboard.updateMany(params);
  }

  async count(params: Prisma.TransportActionDashboardCountArgs) {
    return await this.prisma.transportActionDashboard.count(params);
  }

  async delete(params: Prisma.TransportActionDashboardDeleteArgs) {
    return await this.prisma.transportActionDashboard.delete(params);
  }

  async deleteMany(params: Prisma.TransportActionDashboardDeleteManyArgs) {
    return await this.prisma.transportActionDashboard.deleteMany(params);
  }
}
