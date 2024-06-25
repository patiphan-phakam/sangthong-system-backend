import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class RoleRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('role service');

  async findByRoleId(id: number) {
    return await this.prisma.role.findFirst({
      where: {
        id,
      },
    });
  }

  async findByRolename(name: string) {
    return await this.prisma.role.findFirst({
      where: {
        name,
      },
    });
  }

  async findAll() {
    return await this.prisma.role.findMany();
  }

  async update(id: number, data: Prisma.RoleUpdateInput) {
    return await this.prisma.role.update({
      where: {
        id,
      },
      data: data,
    });
  }

  async create(data: Prisma.RoleCreateInput) {
    return await this.prisma.role.create({ data });
  }

  async delete(id: number) {
    return await this.prisma.role.delete({
      where: {
        id,
      },
    });
  }
}
