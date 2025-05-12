import { Injectable } from '@nestjs/common';
import { DriverDetailBillImageRepo } from './driverDetailBillImage.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailBillImageService {
  constructor(private driverDetailBillImageRepo: DriverDetailBillImageRepo) {}
  create(createRoleDto: Prisma.DriverDetailBillImageCreateInput) {
    return this.driverDetailBillImageRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverDetailBillImageRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverDetailBillImageRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByDriverDetailBillImageId(ddbiId: string) {
    return this.driverDetailBillImageRepo.findFrist({ where: { ddbiId } });
  }

  findByBillId(billId: string) {
    return this.driverDetailBillImageRepo.findFrist({ where: { billId } });
  }

  update(
    ddbiId: string,
    updateRoleDto: Prisma.DriverDetailBillImageUpdateInput,
  ) {
    return this.driverDetailBillImageRepo.update({
      where: { ddbiId },
      data: updateRoleDto,
    });
  }

  remove(ddbiId: string) {
    return this.driverDetailBillImageRepo.delete({ where: { ddbiId } });
  }
}
