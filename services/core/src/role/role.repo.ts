import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class RoleRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('role service');

  async findAll() {
    return await this.prisma.role.findMany({});
  }

  async findFrist(params: Prisma.RoleFindFirstArgs) {
    return await this.prisma.role.findFirst(params);
  }

  async findMany(params: Prisma.RoleFindManyArgs) {
    return await this.prisma.role.findMany(params);
  }

  async create(params: Prisma.RoleCreateArgs) {
    return await this.prisma.role.create(params);
  }

  async createMany(params: Prisma.RoleCreateManyArgs) {
    return await this.prisma.role.createMany(params);
  }

  async update(params: Prisma.RoleUpdateArgs) {
    return await this.prisma.role.update(params);
  }

  async updateMany(params: Prisma.RoleUpdateManyArgs) {
    return await this.prisma.role.updateMany(params);
  }

  async count(params: Prisma.RoleCountArgs) {
    return await this.prisma.role.count(params);
  }

  async delete(params: Prisma.RoleDeleteArgs) {
    return await this.prisma.role.delete(params);
  }

  async deleteMany(params: Prisma.RoleDeleteManyArgs) {
    return await this.prisma.role.deleteMany(params);
  }
}
