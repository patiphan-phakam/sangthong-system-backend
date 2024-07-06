import { Injectable } from '@nestjs/common';
import { CarRepo } from './car.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarService {
  constructor(private carRepo: CarRepo) {}
  create(createCarDto: Prisma.CarCreateInput) {
    return this.carRepo.create(createCarDto);
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.carRepo.findMany({
      where: query ? { ...query } : {},
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
      include: {
        carActivityLog: true,
        carImage: true,
      },
    });
    const result = await this.carRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  async findByCarId(carId: string) {
    return await this.carRepo.findOne({
      where: {
        carId: carId,
      },
      include: {
        carActivityLog: true,
        carImage: true,
      },
    });
  }

  async update(carId: string, update: Prisma.CarUpdateInput) {
    return await this.carRepo.update({
      where: {
        carId: carId,
      },
      data: update,
    });
  }

  async remove(carId: string) {
    const data = {
      where: { carId: carId },
    } as Prisma.CarDeleteArgs;
    return await this.carRepo.delete(data);
  }
}
