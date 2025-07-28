import { Injectable } from '@nestjs/common';
import { DriverDetailRepo } from './driverDetail.repo';
import { Prisma } from '@prisma/client';
import { FrameDetailRepo } from 'src/frameDetail/frameDetail.repo';
import { BillCheckImagesRepo } from 'src/billCheckImages/BillCheckImage.repo';
import { BillPackImagesRepo } from 'src/billPackImages/BillPackImage.repo';
import { DriverLogRepo } from 'src/driverLog/driverLog.repo';

@Injectable()
export class DriverDetailService {
  constructor(
    private driverDetailRepo: DriverDetailRepo,
    private frameDetailRepo: FrameDetailRepo,
    private billCheckImagesRepo: BillCheckImagesRepo,
    private billPackImagesRepo: BillPackImagesRepo,
    private driverLogRepo: DriverLogRepo,
  ) {}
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
    const data = await this.driverDetailRepo.findFrist({
      where: { driverDetailId },
      include: {
        driverDetailBillImage: true,
        driverDetailPaymentImage: true,
        driverDetailReturnImage: true,
      },
      orderBy: [{ trdlevel: 'asc' }, { tlclevel: 'asc' }],
    });
    if (!data) return null;
    const frameDetails = await this.frameDetailRepo.findMany({
      where: { frameId: data.frameId, cusIdMembersoft: data.cusIdMembersoft },
      select: { billId: true },
    });
    const bills = frameDetails.map((data) => data.billId);

    const billPackImages = await this.billPackImagesRepo.findMany({
      where: { billPack: { billId: { in: bills } } },
    });
    const billCheckImages = await await this.billCheckImagesRepo.findMany({
      where: { billCheck: { billId: { in: bills } } },
    });

    // const driverLogs = await this.driverLogRepo.findMany({
    //   where: {
    //     driId: data.driverId,
    //     driverDetailId: data.driverDetailId,
    //   },
    // });
    return {
      ...data,
      billPackImages,
      billCheckImages,
      // driverLogs,
    };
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
