import { Injectable } from '@nestjs/common';
import { CreateCarDto } from './dto/create-car.dto';
import { UpdateCarDto } from './dto/update-car.dto';
import { CarRepo } from './car.repo';

@Injectable()
export class CarService {
  constructor(private carRepo: CarRepo) {}
  create(createCarDto: CreateCarDto) {
    return 'This action adds a new car';
  }

  async findAll() {
    const dataAll = await this.carRepo.findAll();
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
