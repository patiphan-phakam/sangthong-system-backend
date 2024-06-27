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
    const dataAll = await this.carRepo.findMany({take:take , skip:skip});
    const countdata = await this.carRepo.count();
    return {
      data: dataAll,
      count: countdata,
    };
  }

  findOne(id: number) {
    return `This action returns a #${id} car`;
  }

  update(id: number, updateCarDto: UpdateCarDto) {
    return `This action updates a #${id} car`;
  }

  remove(id: number) {
    return `This action removes a #${id} car`;
  }
}
