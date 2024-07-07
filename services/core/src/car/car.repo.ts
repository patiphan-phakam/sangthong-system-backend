import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('car service');

  async findAll() {
    return await this.prisma.car.findMany();
  }

  async findOne(query: Prisma.CarFindManyArgs) {
    return await this.prisma.car.findFirst(query);
  }

  async findMany(query: Prisma.CarFindManyArgs) {
    return await this.prisma.car.findMany(query);
  }

  async count() {
    return await this.prisma.car.count();
  }

  async update(data: Prisma.CarUpdateArgs) {
    return await this.prisma.car.update(data);
  }

  async create(data: Prisma.CarCreateInput) {
    return await this.prisma.car.create({ data });
  }

  async delete(data: Prisma.CarDeleteArgs) {
    return await this.prisma.car.delete(data);
  }
}
