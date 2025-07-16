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

  findByDriverCarRefuelId(driLogId: string) {
    return this.driverCarRefuelRepo.findFrist({ where: { driLogId } });
  }

  update(driLogId: string, updateRoleDto: Prisma.DriverCarRefuelUpdateInput) {
    return this.driverCarRefuelRepo.update({
      where: { driLogId },
      data: updateRoleDto,
    });
  }

  remove(driLogId: string) {
    return this.driverCarRefuelRepo.delete({ where: { driLogId } });
  }
}
