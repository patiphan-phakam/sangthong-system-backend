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

  async findMany(query: Prisma.CarFindManyArgs) {
    console.log(query);
    
    return await this.prisma.car.findMany(query);
  }

  async count() {
    return await this.prisma.car.count();
  }

  async update(userId: string, data: Prisma.CarUpdateArgs) {
    return await this.prisma.car.update({
      where: {
        carId: userId,
      },
      data: data,
    });
  }

  async create(data: Prisma.CarCreateInput) {
    return await this.prisma.car.create({ data });
  }

  async delete(id: string) {
    return await this.prisma.car.delete({
      where: {
        carId: id,
      },
    });
  }
}
