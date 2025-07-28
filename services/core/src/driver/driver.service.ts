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

  async findByDriverId(driverId: string) {
    const data = (await this.driverRepo.findFrist({
      where: { driverId },
      include: {
        driverDetail: true,
        driverCarImage: true,
        DriverCarRefuel: true,
      },
    })) as any;

    const lastMilesStart = data.lastMilesStart ? data.lastMilesStart : 0;
    const lastMilesEnd = data.lastMilesEnd ? data.lastMilesEnd : 0;
    const distance =
      (+lastMilesEnd.number || 0) - (+lastMilesStart.number || 0);
    const refuel = data.DriverCarRefuel[0];
    const consumptionRate = refuel.price ? refuel.price / distance : 0;
    // console.log(
    //   +lastMilesEnd.number,
    //   +lastMilesStart.number,
    //   distance,
    //   refuel,
    //   consumptionRate,
    // );

    return { ...data, distance, consumptionRate };
  }

  async findByTrid(driverId: string) {
    return await this.driverRepo.findFrist({
      where: { trId: driverId },
      include: { driverDetail: true },
    });
  }

  update(driverId: string, updateRoleDto: Prisma.DriverUpdateInput) {
    return this.driverRepo.update({
      where: { driverId },
      data: updateRoleDto,
    });
  }

  async updateBytrId(trId: string, updateRoleDto: string) {
    const findDriver = await this.driverRepo.findFrist({ where: { trId } });
    const updateStatus = await this.driverRepo.updateMany({
      where: { trId: trId },
      data: { status: updateRoleDto },
    });
    return updateStatus.count === 1
      ? { data: findDriver, status: 200 }
      : { data: {}, status: 500 };
  }

  remove(driverId: string) {
    return this.driverRepo.delete({ where: { driverId } });
  }
}
