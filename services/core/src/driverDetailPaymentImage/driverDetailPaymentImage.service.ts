import { Injectable } from '@nestjs/common';
import { DriverDetailPaymentImageRepo } from './driverDetailPaymentImage.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailPaymentImageService {
  constructor(
    private driverDetailPaymentImageRepo: DriverDetailPaymentImageRepo,
  ) {}
  create(createRoleDto: Prisma.DriverDetailPaymentImageCreateInput) {
    return this.driverDetailPaymentImageRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverDetailPaymentImageRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverDetailPaymentImageRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByDriverDetailPaymentImageId(ddpiId: string) {
    return this.driverDetailPaymentImageRepo.findFrist({ where: { ddpiId } });
  }

  findByBillId(billId: string) {
    return this.driverDetailPaymentImageRepo.findFrist({ where: { billId } });
  }

  update(
    ddpiId: string,
    updateRoleDto: Prisma.DriverDetailPaymentImageUpdateInput,
  ) {
    return this.driverDetailPaymentImageRepo.update({
      where: { ddpiId },
      data: updateRoleDto,
    });
  }

  remove(ddpiId: string) {
    return this.driverDetailPaymentImageRepo.delete({ where: { ddpiId } });
  }
}
