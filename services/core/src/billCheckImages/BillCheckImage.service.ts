import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BillCheckImagesRepo } from './BillCheckImage.repo';
import { BillCheckRepo } from 'src/billCheck/BillCheck.repo';
import { BillLogService } from 'src/billLog/BillLog.service';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { BillRepo } from 'src/bill/Bill.repo';
import { TransportationRouteDetailRepo } from 'src/transportationRouteDetail/transportationRouteDetail.repo';
import { FrameDetailRepo } from 'src/frameDetail/frameDetail.repo';

@Injectable()
export class BillCheckImagesService {
  constructor(
    private billCheckImagesRepo: BillCheckImagesRepo,
    private billCheckRepo: BillCheckRepo,
    private billRepo: BillRepo,
    private billLogRepo: BillLogRepo,
    private frameDetailRepo: FrameDetailRepo,
  ) {}
  async create(
    billCheckId: string,
    file: any,
    userId: string,
    username: string,
  ) {
    if (file.length === 0) {
      throw new NotFoundException('No files found');
    }
    const findBillCheck = await this.billCheckRepo.findFrist({
      where: { billCheckId },
    });

    if (!findBillCheck) {
      throw new NotFoundException('Not found billCheckId');
    }

    const findBill = await this.billRepo.findFrist({
      where: { billId: findBillCheck.billId },
    });

    const createImageData: Prisma.BillCheckImagesCreateInput = {
      billCheck: {
        connect: {
          billCheckId: billCheckId,
        },
      },
      image: file[0].filename,
    };
    const createImage = this.billCheckImagesRepo.create({
      data: createImageData,
    });

    let createLogData: Prisma.BillLogCreateInput = {
      userId,
      username,
      bill: {
        connect: {
          billId: findBillCheck.billId,
        },
      },
      cusId: findBill.cusId,
      storeName: findBill.storeName,
      action: `CREATE`,
      detail: `create bill check images id:${billCheckId} successfully`,
    };
    if (!createImage) {
      createLogData = {
        ...createLogData,
        detail: `create bill check images id:${billCheckId} failed`,
      };
    }
    await this.billLogRepo.create({ data: createLogData });
    return createImage;
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billCheckImagesRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billCheckImagesRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillCheckImagesId(bciId: string) {
    return this.billCheckImagesRepo.findFrist({ where: { bciId } });
  }

  findByBillCheckId(billCheckId: string) {
    return this.billCheckImagesRepo.findMany({ where: { billCheckId } });
  }
  async findFormDriverId(cusIdMemberSoft: string, frameid: string) {
    const frameDetails = await this.frameDetailRepo.findMany({
      where: { frameId: frameid, cusIdMembersoft: cusIdMemberSoft },
      select: { billId: true },
    });
    const bills = frameDetails.map((data) => data.billId);

    if (bills.length > 0) {
      return this.billCheckImagesRepo.findMany({
        where: { billCheck: { billId: { in: bills } } },
      });
    } else {
      return [];
    }
  }
  update(bciId: string, updateRoleDto: Prisma.BillCheckImagesUpdateInput) {
    return this.billCheckImagesRepo.update({
      where: { bciId },
      data: updateRoleDto,
    });
  }

  async remove(bciId: string, userId: string, username: string) {
    const findImage = await this.billCheckImagesRepo.findFrist({
      where: { bciId },
    });
    if (!findImage) {
      throw new NotFoundException('Not found billCheckImagesId');
    }
    const deleteImages = await this.billCheckImagesRepo.delete({
      where: { bciId },
    });
    if (!deleteImages) {
      return deleteImages;
    }
    const findBillCheck = await this.billCheckRepo.findFrist({
      where: { billCheckId: findImage.billCheckId },
    });

    const findBill = await this.billRepo.findFrist({
      where: { billId: findBillCheck.billId },
    });

    let createLogData: Prisma.BillLogCreateInput = {
      userId,
      username,
      bill: {
        connect: {
          billId: findBillCheck.billId,
        },
      },
      cusId: findBill.cusId,
      storeName: findBill.storeName,
      action: `DELETE`,
      detail: `delete bill check images id:${bciId} successfully`,
    };
    if (!deleteImages) {
      createLogData = {
        ...createLogData,
        detail: `delete bill check images id:${bciId} failed`,
      };
    }
    await this.billLogRepo.create({ data: createLogData });
    return deleteImages;
  }
}
