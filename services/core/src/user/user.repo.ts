import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class UserRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('User service');

  async findByUserId(userId: string) {
    return await this.prisma.user.findFirst({
      where: {
        userId,
      },
    });
  }

  async findByUsername(username: string) {
    return await this.prisma.user.findFirst({
      where: {
        username,
      },
    });
  }

  async findAll() {
    return await this.prisma.user.findMany({});
  }

  async findDataTable(query: object, skip: number, take: number) {
    return await this.prisma.user.findMany({
      where: { ...query },
      skip: skip,
      take: take,
    });
  }
  async findCountDataTable(query: object, skip: number, take: number) {
    return await this.prisma.user.count({
      where: { ...query },
      skip: skip,
      take: take,
    });
  }

  async update(userId: string, data: Prisma.UserUpdateInput) {
    return await this.prisma.user.update({
      where: {
        userId,
      },
      data: { ...data, updateAt: new Date() },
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
}
