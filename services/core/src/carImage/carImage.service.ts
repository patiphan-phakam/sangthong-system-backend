import { Injectable } from '@nestjs/common';
import { CarImageRepo } from './carImage.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarImageService {
  constructor(private carImageRepo: CarImageRepo) {}
  create(createRoleDto: Prisma.CarImageCreateInput) {
    return this.carImageRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.carImageRepo.findAll();
  }

  findByCarImageId(carImageId: string) {
    return this.carImageRepo.findFrist({ where: { carImageId } });
  }

   findByCarId(carId: string) {
    return this.carImageRepo.findFrist({ where: { carId } });
  }


  update(carImageId: string, updateRoleDto: Prisma.CarImageUpdateInput) {
    return this.carImageRepo.update({
      where: { carImageId },
      data: updateRoleDto,
    });
  }

  remove(carImageId: string) {
    return this.carImageRepo.delete({ where: { carImageId } });
  }
}
