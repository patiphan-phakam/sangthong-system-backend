import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ModuleRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('module service');

  async findFrist(condition: Prisma.ModuleFindFirstArgs) {
    return await this.prisma.module.findFirst(condition);
  }

  async findMany(condition: Prisma.ModuleFindManyArgs) {
    return await this.prisma.module.findMany(condition);
  }

  async count(condition: Prisma.ModuleCountArgs) {
    return await this.prisma.module.count(condition);
  }

  async findByModuleId(id: number) {
    return await this.prisma.module.findFirst({
      where: {
        id,
      },
    });
  }

  async findByModulename(name: string) {
    return await this.prisma.module.findFirst({
      where: {
        name,
      },
    });
  }

  async findAll() {
    return await this.prisma.module.findMany();
  }

  async update(id: number, data: Prisma.ModuleUpdateInput) {
    return await this.prisma.module.update({
      where: {
        id,
      },
      data: data,
    });
  }

  async create(data: Prisma.ModuleCreateInput) {
    return await this.prisma.module.create({ data });
  }

  async delete(id: number) {
    return await this.prisma.module.delete({
      where: {
        id,
      },
    });
  }
}
