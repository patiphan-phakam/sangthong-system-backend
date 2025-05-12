import { Injectable } from '@nestjs/common';
import { DriverDetailReturnImageRepo } from './driverDetailReturnImage.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverDetailReturnImageService {
  constructor(
    private driverDetailReturnImageRepo: DriverDetailReturnImageRepo,
  ) {}
  create(createRoleDto: Prisma.DriverDetailReturnImageCreateInput) {
    return this.driverDetailReturnImageRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverDetailReturnImageRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverDetailReturnImageRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByDriverDetailReturnImageId(ddriId: string) {
    return this.driverDetailReturnImageRepo.findFrist({ where: { ddriId } });
  }

  findByBillId(billId: string) {
    return this.driverDetailReturnImageRepo.findFrist({ where: { billId } });
  }

  update(
    ddriId: string,
    updateRoleDto: Prisma.DriverDetailReturnImageUpdateInput,
  ) {
    return this.driverDetailReturnImageRepo.update({
      where: { ddriId },
      data: updateRoleDto,
    });
  }

  remove(ddriId: string) {
    return this.driverDetailReturnImageRepo.delete({ where: { ddriId } });
  }
}
