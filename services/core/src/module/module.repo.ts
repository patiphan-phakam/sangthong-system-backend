import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ModuleRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('module service');

  async findAll() {
    return await this.prisma.module.findMany({});
  }

  async findFrist(params: Prisma.ModuleFindFirstArgs) {
    return await this.prisma.module.findFirst(params);
  }

  async findMany(params: Prisma.ModuleFindManyArgs) {
    return await this.prisma.module.findMany(params);
  }

  async create(params: Prisma.ModuleCreateArgs) {
    return await this.prisma.module.create(params);
  }

  async createMany(params: Prisma.ModuleCreateManyArgs) {
    return await this.prisma.module.createMany(params);
  }

  async update(params: Prisma.ModuleUpdateArgs) {
    return await this.prisma.module.update(params);
  }

  async updateMany(params: Prisma.ModuleUpdateManyArgs) {
    return await this.prisma.module.updateMany(params);
  }

  async count(params: Prisma.ModuleCountArgs) {
    return await this.prisma.module.count(params);
  }

  async delete(params: Prisma.ModuleDeleteArgs) {
    return await this.prisma.module.delete(params);
  }

  async deleteMany(params: Prisma.ModuleDeleteManyArgs) {
    return await this.prisma.module.deleteMany(params);
  }
}
