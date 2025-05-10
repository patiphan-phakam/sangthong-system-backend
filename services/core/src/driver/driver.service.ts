import { Injectable } from '@nestjs/common';
import { DriverRepo } from './driver.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverService {
  constructor(private driverRepo: DriverRepo) {}
  create(createRoleDto: Prisma.DriverCreateInput) {
    return this.driverRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByDriverId(driverId: string) {
    return this.driverRepo.findFrist({
      where: { driverId },
      include: { driverDetail: true },
    });
  }

  findByBillId(billId: string) {
    return this.driverRepo.findFrist({ where: { billId } });
  }

  update(driverId: string, updateRoleDto: Prisma.DriverUpdateInput) {
    return this.driverRepo.update({
      where: { driverId },
      data: updateRoleDto,
    });
  }

  remove(driverId: string) {
    return this.driverRepo.delete({ where: { driverId } });
  }
}
