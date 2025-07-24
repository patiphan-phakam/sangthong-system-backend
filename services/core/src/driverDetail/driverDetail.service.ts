import { Injectable } from '@nestjs/common';
import { DriverDetailRepo } from './driverDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailService {
  constructor(private driverDetailRepo: DriverDetailRepo) {}
  create(createRoleDto: Prisma.DriverDetailCreateInput) {
    return this.driverDetailRepo.create({
      data: createRoleDto,
    });
  }
  createMany(createRoleDto: Prisma.DriverDetailCreateManyInput) {
    return this.driverDetailRepo.createMany({
      data: createRoleDto,
    });
  }
  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverDetailRepo.findMany({
      where: { ...query },
      orderBy: [{ trdlevel: 'asc' }, { tlclevel: 'asc' }],
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }
  async findByTrId(trId: string) {
    return await this.driverDetailRepo.findMany({
      where: { driver: { trId: trId } },
      include: {
        driverDetailBillImage: true,
        driverDetailPaymentImage: true,
        driverDetailReturnImage: true,
      },
      orderBy: [{ trdlevel: 'desc' }, { tlclevel: 'desc' }],
    });
  }
  async findByDriverDetailId(driverDetailId: string) {
    return await this.driverDetailRepo.findFrist({
      where: { driverDetailId },
      include: {
        driverDetailBillImage: true,
        driverDetailPaymentImage: true,
        driverDetailReturnImage: true,
      },
      orderBy: [{ trdlevel: 'asc' }, { tlclevel: 'asc' }],
    });
  }

  findByBillId(billId: string) {
    return this.driverDetailRepo.findFrist({ where: { billId } });
  }

  update(
    driverDetailId: string,
    updateRoleDto: Prisma.DriverDetailUpdateInput,
  ) {
    return this.driverDetailRepo.update({
      where: { driverDetailId },
      data: updateRoleDto,
    });
  }

  remove(driverDetailId: string) {
    return this.driverDetailRepo.delete({ where: { driverDetailId } });
  }
}
