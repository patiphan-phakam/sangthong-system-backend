import { Injectable } from '@nestjs/common';
import { CarActivityRepo } from './carActivity.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CarActivityService {
  constructor(private carActivityRepo: CarActivityRepo) {}
  create(createRoleDto: Prisma.CarActivityCreateInput) {
    return this.carActivityRepo.create({
      data: {
        ...createRoleDto,
        numbersOrDays: Number(createRoleDto.numbersOrDays),
      },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.carActivityRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.carActivityRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }
  async findCarOptions() {
    return await this.carActivityRepo.findMany({
      orderBy: { id: 'asc' },
    });
  }

  findByAcId(acId: string) {
    return this.carActivityRepo.findFrist({ where: { acId } });
  }

  update(acId: string, updateRoleDto: Prisma.CarActivityUpdateInput) {
    return this.carActivityRepo.update({
      where: { acId },
      data: {
        ...updateRoleDto,
        numbersOrDays: Number(updateRoleDto.numbersOrDays),
      },
    });
  }

  remove(acId: string) {
    return this.carActivityRepo.delete({ where: { acId } });
  }
}
