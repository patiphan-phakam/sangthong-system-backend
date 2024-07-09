import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class UserMapRole {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('userMapRole service');

  async findAll() {
    return await this.prisma.userMapRole.findMany({});
  }

  async findFrist(params: Prisma.UserMapRoleFindFirstArgs) {
    return await this.prisma.userMapRole.findFirst(params);
  }

  async findMany(params: Prisma.UserMapRoleFindManyArgs) {
    return await this.prisma.userMapRole.findMany(params);
  }

  async create(params: Prisma.UserMapRoleCreateArgs) {
    return await this.prisma.userMapRole.create(params);
  }

  async createMany(params: Prisma.UserMapRoleCreateManyArgs) {
    return await this.prisma.userMapRole.createMany(params);
  }

  async update(params: Prisma.UserMapRoleUpdateArgs) {
    return await this.prisma.userMapRole.update(params);
  }

  async updateMany(params: Prisma.UserMapRoleUpdateManyArgs) {
    return await this.prisma.userMapRole.updateMany(params);
  }

  async count(params: Prisma.UserMapRoleCountArgs) {
    return await this.prisma.userMapRole.count(params);
  }

  async delete(params: Prisma.UserMapRoleDeleteArgs) {
    return await this.prisma.userMapRole.delete(params);
  }

  async deleteMany(params: Prisma.UserMapRoleDeleteManyArgs) {
    return await this.prisma.userMapRole.deleteMany(params);
  }
  
}
