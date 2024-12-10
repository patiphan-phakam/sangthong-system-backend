import { Injectable } from '@nestjs/common';
import { CarActivityLogRepo } from './carActivityLog.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarActivityLogService {
  constructor(private carActivitylogRepo: CarActivityLogRepo) {}
  create(createRoleDto: Prisma.CarActivityLogCreateInput) {
    return this.carActivitylogRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.carActivitylogRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
      // include: {
      //   car: true,
      //   carActivity: true,
      //   user: true,
      // },
    });
    const result = await this.carActivitylogRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByAcId(aclId: string) {
    return this.carActivitylogRepo.findFrist({ where: { aclId } });
  }

  update(id: string, updateRoleDto: Prisma.CarActivityLogUpdateInput) {
    return this.carActivitylogRepo.update({
      where: { aclId: id },
      data: updateRoleDto,
    });
  }

  remove(id: string) {
    return this.carActivitylogRepo.delete({ where: { aclId: id } });
  }
}
