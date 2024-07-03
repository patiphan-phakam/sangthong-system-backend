import { Injectable } from '@nestjs/common';
import { CarActivityRepo } from './carActivity.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarActivityService {
  constructor(private carActivityRepo: CarActivityRepo) {}
  create(createRoleDto: Prisma.CarActivityCreateInput) {
    return this.carActivityRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.carActivityRepo.findAll();
  }

  findByAcId(acId: string) {
    return this.carActivityRepo.findFrist({ where: { acId } });
  }

  update(acId: string, updateRoleDto: Prisma.CarActivityUpdateInput) {
    return this.carActivityRepo.update({
      where: { acId },
      data: updateRoleDto,
    });
  }

  remove(acId: string) {
    return this.carActivityRepo.delete({ where: { acId } });
  }
}
