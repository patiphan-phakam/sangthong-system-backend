import { Injectable } from '@nestjs/common';
import { CreateCarDto } from './dto/create-car.dto';
import { UpdateCarDto } from './dto/update-car.dto';
import { CarRepo } from './car.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarService {
  constructor(private carRepo: CarRepo) {}
  create(createCarDto: Prisma.CarCreateInput) {
    return this.carRepo.create(createCarDto);
  }

  async findAll(take: number, skip: number) {
    const dataAll = await this.carRepo.findMany({
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const countdata = await this.carRepo.count();
    return {
      data: dataAll,
      count: countdata,
    };
  }

  findOne(id: number) {
    return `This action returns a #${id} car`;
  }

  async update(carId: string, updateCarDto: UpdateCarDto) {
    return await this.carRepo.update({
      where: {
        carId: carId,
      },
      data: updateCarDto,
    });
  }

  async remove(id: string) {
    const data = {
      where: { carId: id },
    } as Prisma.CarDeleteArgs;
    return await this.carRepo.delete(data);
  }
}
