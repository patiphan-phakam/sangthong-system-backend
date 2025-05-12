import { Injectable } from '@nestjs/common';
import { DriverLogRepo } from './driverLog.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverLogService {
  constructor(private driverLogRepo: DriverLogRepo) {}
  create(createRoleDto: Prisma.DriverLogCreateInput) {
    return this.driverLogRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverLogRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverLogRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByDriverLogId(driLogId: string) {
    return this.driverLogRepo.findFrist({ where: { driLogId } });
  }

  update(driLogId: string, updateRoleDto: Prisma.DriverLogUpdateInput) {
    return this.driverLogRepo.update({
      where: { driLogId },
      data: updateRoleDto,
    });
  }

  remove(driLogId: string) {
    return this.driverLogRepo.delete({ where: { driLogId } });
  }
}
