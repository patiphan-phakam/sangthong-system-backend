import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class RoleMapModuleRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('roleMapModule service');

  async findAll() {
    return await this.prisma.roleMapModule.findMany({});
  }

  async findFrist(params: Prisma.RoleMapModuleFindFirstArgs) {
    return await this.prisma.roleMapModule.findFirst(params);
  }

  async findMany(params: Prisma.RoleMapModuleFindManyArgs) {
    return await this.prisma.roleMapModule.findMany(params);
  }

  async create(params: Prisma.RoleMapModuleCreateArgs) {
    return await this.prisma.roleMapModule.create(params);
  }

  async createMany(params: Prisma.RoleMapModuleCreateManyArgs) {
    return await this.prisma.roleMapModule.createMany(params);
  }

  async update(params: Prisma.RoleMapModuleUpdateArgs) {
    return await this.prisma.roleMapModule.update(params);
  }

  async updateMany(params: Prisma.RoleMapModuleUpdateManyArgs) {
    return await this.prisma.roleMapModule.updateMany(params);
  }

  async count(params: Prisma.RoleMapModuleCountArgs) {
    return await this.prisma.roleMapModule.count(params);
  }

  async delete(params: Prisma.RoleMapModuleDeleteArgs) {
    return await this.prisma.roleMapModule.delete(params);
  }

  async deleteMany(params: Prisma.RoleMapModuleDeleteManyArgs) {
    return await this.prisma.roleMapModule.deleteMany(params);
  }
}
