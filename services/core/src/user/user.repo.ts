import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class UserRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('User service');

  async findByUserId(userId: string) {
    const data = await this.prisma.user.findFirst({
      where: {
        userId,
      },
    });
    return data;
  }

  async findByUsername(username: string) {
    return await this.prisma.user.findFirst({
      where: {
        username,
      },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.prisma.user.findMany({
      where: { ...query },
      skip: skip,
      take: take,
    });

    const total = await this.prisma.user.count({
      where: { ...query },
    });

    return { data, total };
  }

  async update(userId: string, data: Prisma.UserUpdateInput) {
    return await this.prisma.user.update({
      where: {
        userId,
      },
      data: { ...data, updateAt: new Date() },
    });
  }
  async updateImage(userId: string, image: string) {
    return await this.prisma.user.update({
      where: {
        userId,
      },
      data: { image: image },
    });
  }
  async create(data: Prisma.UserCreateInput) {
    return await this.prisma.user.create({ data });
  }

  async delete(userId: string) {
    return await this.prisma.user.delete({
      where: {
        userId,
      },
    });
  }

  async assignRole(userId: string, roleId: string[]) {
    const roles = roleId.map((item: string) => ({ roleId: item }))
    return await this.prisma.user.update({
      where: {
        userId,
      },
      data: {
        userMapRole: {
          set: [],
          createMany: {
            data: roles,
          },
        },
      },
    });
  }
  
  async findRoleByUserId(userId: string) {
    return await this.prisma.userMapRole.findMany({
      where: {
        userId,
      },
    });
  }
}
