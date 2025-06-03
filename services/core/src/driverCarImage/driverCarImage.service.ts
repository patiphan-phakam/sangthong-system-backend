import { Injectable } from '@nestjs/common';
import { DriverCarImageRepo } from './driverCarImage.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverCarImageService {
  constructor(private driverCarImageRepo: DriverCarImageRepo) {}
  create(createRoleDto: Prisma.DriverCarImageCreateInput) {
    return this.driverCarImageRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverCarImageRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverCarImageRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByDriverCarImageId(driverCarImageId: string) {
    return this.driverCarImageRepo.findFrist({ where: { driverCarImageId } });
  }
  findByDriverId(driverId: string) {
    return this.driverCarImageRepo.findMany({ where: { driverId } });
  }
  update(
    driverCarImageId: string,
    updateRoleDto: Prisma.DriverCarImageUpdateInput,
  ) {
    return this.driverCarImageRepo.update({
      where: { driverCarImageId },
      data: updateRoleDto,
    });
  }

  remove(driverCarImageId: string) {
    return this.driverCarImageRepo.delete({ where: { driverCarImageId } });
  }
}
