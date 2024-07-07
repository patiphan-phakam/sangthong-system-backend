import { Injectable } from '@nestjs/common';
import { CarActivityLogRepo } from './carActivityLog.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarActivityLogService {
  constructor(private carActivityRepo: CarActivityLogRepo) {}
  create(createRoleDto: Prisma.CarActivityLogCreateInput) {
    return this.carActivityRepo.create({ data: createRoleDto });
  }

  findAll(query: object, skip: number, take: number) {
    return this.carActivityRepo.findMany({
      where: { ...query },
      skip: skip,
      take: take,
    });
  }

  findByAcId(aclId: string) {
    return this.carActivityRepo.findFrist({ where: { aclId } });
  }

  update(id: number, updateRoleDto: Prisma.CarActivityLogUpdateInput) {
    return this.carActivityRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.carActivityRepo.delete({ where: { id } });
  }
}
