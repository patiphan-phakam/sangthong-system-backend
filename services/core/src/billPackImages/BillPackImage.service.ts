import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BillPackImagesRepo } from './BillPackImage.repo';
import { BillPackRepo } from 'src/billPack/BillPack.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { BillRepo } from 'src/bill/Bill.repo';
import { FrameDetailRepo } from 'src/frameDetail/frameDetail.repo';

@Injectable()
export class BillPackImagesService {
  constructor(
    private billPackImagesRepo: BillPackImagesRepo,
    private billPackRepo: BillPackRepo,
    private billLogRepo: BillLogRepo,
    private billRepo: BillRepo,
    private frameDetailRepo: FrameDetailRepo,
  ) {}

  async create(
    billPackId: string,
    file: any,
    userId: string,
    username: string,
  ) {
    if (file.length === 0) {
      throw new NotFoundException('No files found');
    }
    const findBillPack = await this.billPackRepo.findFrist({
      where: { billPackId },
    });
    if (!findBillPack) {
      throw new NotFoundException('Not found billPackId');
    }

    const findBill = await this.billRepo.findFrist({
      where: { billId: findBillPack.billId },
    });

    const createImage: Prisma.BillPackImagesCreateInput = {
      billPack: {
        connect: {
          billPackId: billPackId,
        },
      },
      image: file[0].filename,
    };

    let createLogData: Prisma.BillLogCreateInput = {
      userId,
      username,
      bill: {
        connect: {
          billId: findBillPack.billId,
        },
      },
      storeName: findBill.storeName,
      action: `CREATE`,
      detail: `create bill pack images id:${billPackId} successfully`,
    };
    if (!createImage) {
      createLogData = {
        ...createLogData,
        detail: `create bill pack images id:${billPackId} failed`,
      };
    }
    await this.billLogRepo.create({ data: createLogData });
    return this.billPackImagesRepo.create({ data: createImage });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billPackImagesRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billPackImagesRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillPackImagesId(bpiId: string) {
    return this.billPackImagesRepo.findFrist({ where: { bpiId } });
  }

  findByBillId(billPackId: string) {
    return this.billPackImagesRepo.findMany({ where: { billPackId } });
  }
  async findFormDriverId(cusIdMemberSoft: string, frameid: string) {
    const frameDetails = await this.frameDetailRepo.findMany({
      where: { frameId: frameid, cusIdMembersoft: cusIdMemberSoft },
      select: { billId: true },
    });
    const bills = frameDetails.map((data) => data.billId);

    if (bills.length > 0) {
      return this.billPackImagesRepo.findMany({
        where: { billPack: { billId: { in: bills } } },
      });
    } else {
      return [];
    }
  }
  update(bpiId: string, updateRoleDto: Prisma.BillPackImagesUpdateInput) {
    return this.billPackImagesRepo.update({
      where: { bpiId },
      data: updateRoleDto,
    });
  }

  async remove(bpiId: string, userId: string, username: string) {
    const findImage = await this.billPackImagesRepo.findFrist({
      where: { bpiId },
    });
    if (!findImage) {
      throw new NotFoundException('Not found billPackImagesId');
    }
    const deleteImages = this.billPackImagesRepo.delete({ where: { bpiId } });
    if (!deleteImages) {
      return deleteImages;
    }
    const findBillPack = await this.billPackRepo.findFrist({
      where: { billPackId: findImage.billPackId },
    });

    const findBill = await this.billRepo.findFrist({
      where: { billId: findBillPack.billId },
    });

    let createLogData: Prisma.BillLogCreateInput = {
      userId,
      username,
      bill: {
        connect: {
          billId: findBillPack.billId,
        },
      },
      cusId: findBill.cusId,
      storeName: findBill.storeName,
      action: `DELETE`,
      detail: `delete bill pack images id:${bpiId} successfully`,
    };
    if (!deleteImages) {
      createLogData = {
        ...createLogData,
        detail: `delete bill pack images id:${bpiId} failed`,
      };
    }
    await this.billLogRepo.create({ data: createLogData });
    return deleteImages;
  }
}
