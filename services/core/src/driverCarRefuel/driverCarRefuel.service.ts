import { Injectable } from '@nestjs/common';
import { DriverCarRefuelRepo } from './driverCarRefuel.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverCarRefuelService {
  constructor(private driverCarRefuelRepo: DriverCarRefuelRepo) {}
  create(createRoleDto: Prisma.DriverCarRefuelCreateInput) {
    return this.driverCarRefuelRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverCarRefuelRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverCarRefuelRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByDriverCarRefuelId(id: number) {
    return this.driverCarRefuelRepo.findFrist({ where: { id } });
  }
  findByDriverId(driverId: string) {
    return this.driverCarRefuelRepo.findMany({
      where: { driverId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  update(id: number, updateRoleDto: Prisma.DriverCarRefuelUpdateInput) {
    return this.driverCarRefuelRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.driverCarRefuelRepo.delete({ where: { id } });
  }
}
