import { Injectable, Logger } from '@nestjs/common';
import { BillRepo } from 'src/bill/Bill.repo';
import { UserRepo } from 'src/user/user.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { BillPackRepo } from 'src/billPack/BillPack.repo';
import { BillCheckRepo } from 'src/billCheck/BillCheck.repo';
import { BillPackImagesRepo } from 'src/billPackImages/BillPackImage.repo';
import { BillCheckImagesRepo } from 'src/billCheckImages/BillCheckImage.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ReportBillService {
  constructor(
    private billRepo: BillRepo,
    private userRepo: UserRepo,
    private billLog: BillLogRepo,
    private billPackRepo: BillPackRepo,
    private billCheckRepo: BillCheckRepo,
    private billPackImagesRepo: BillPackImagesRepo,
    private billCheckImagesRepo: BillCheckImagesRepo,
  ) {}
  async findReportBill(
    query: any,
    skip: number,
    take: number,
    sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    const orderBy: Prisma.BillOrderByWithRelationInput[] = sorter?.field
      ? [
          { [sorter.field]: sorter.order as Prisma.SortOrder },
          { id: 'asc' as Prisma.SortOrder }, // ✅ fix type
        ]
      : [{ id: 'asc' as Prisma.SortOrder }]; // ✅ fix type

    console.log(query);

    let where: any = {
      ...(query &&
        query.date && {
          createdAt: query.date
            ? { gte: new Date(query.date[0]), lte: new Date(query.date[1]) }
            : undefined,
        }),
      ...(query &&
        query.storeId && { cusIdMembersoft: { contains: query.storeId } }),
      ...(query &&
        query.storeName && { storeName: { contains: query.storeName } }),
      ...(query && query.billId && { billId: { contains: query.billId } }),
      ...(query &&
        query.deliveryStatus && {
          deliveryStatus: { contains: query.deliveryStatus },
        }),
    };
    const bill = await this.billRepo.findMany({
      where: where,
      take: take,
      skip: skip,
      include: {
        billCheck: true,
        billPack: true,
        billWithdraw: true,
      },
      // orderBy: { id: 'desc' },
      orderBy,
    });

    const total = await this.billRepo.count({
      where: where,
    });

    const getUser = await this.userRepo.findMany({});

    let data = bill.map((item: any) => {
      let dataRes: any = { ...item };
      if (item.billWithdraw) {
        const user = item.billWithdraw[0];
        // Logger.debug(1, user);
        if (user) {
          const getBillWithdrawUser = getUser.find(
            (x) => x.userId === item.billWithdraw[0].userId,
          );
          if (getBillWithdrawUser) {
            dataRes.billWithdrawUser = {
              userId: getBillWithdrawUser.userId,
              lastName: getBillWithdrawUser.firstName,
              firstName: getBillWithdrawUser.lastName,
              email: getBillWithdrawUser.email,
              nickName: getBillWithdrawUser.nickname,
            };
          }
        }
      }
      if (item.billCheck) {
        const user = item.billCheck[0];
        // Logger.debug(2, user);
        if (user) {
          const getBillCheckUser = getUser.find(
            (x) => x.userId === user.userId,
          );
          if (getBillCheckUser) {
            dataRes.billCheckUser = {
              userId: getBillCheckUser.userId,
              lastName: getBillCheckUser.firstName,
              firstName: getBillCheckUser.lastName,
              email: getBillCheckUser.email,
              nickName: getBillCheckUser.nickname,
            };
          }
        }
      }
      if (item.billPack) {
        const user = item.billPack[0];
        // Logger.debug(3, user);
        if (user) {
          const getBillPackUser = getUser.find(
            (x) => x.userId === item.billPack[0].userId,
          );
          if (getBillPackUser) {
            dataRes.billPackUser = {
              userId: getBillPackUser.userId,
              lastName: getBillPackUser.firstName,
              firstName: getBillPackUser.lastName,
              email: getBillPackUser.email,
              nickName: getBillPackUser.nickname,
            };
          }
        }
      }

      return dataRes;
    });

    if (query && query.withdrawName) {
      data = data.filter((item: any) =>
        item.billWithdrawUser?.nickName?.includes(query.withdrawName),
      );
    }
    if (query && query.packName) {
      data = data.filter((item: any) =>
        item.billPackUser?.nickName?.includes(query.packName),
      );
    }
    if (query && query.checkName) {
      data = data.filter((item: any) =>
        item.billCheckUser?.nickName?.includes(query.checkName),
      );
    }

    return {
      data: data,
      total:
        (query && query.withdrawName) ||
        (query && query.packName) ||
        (query && query.checkName)
          ? data.length
          : total,
    };
  }

  async findReportBillDetailWithBillId(billId: string) {
    const getUser = await this.userRepo.findMany({});
    const billLog = await this.billLog.findMany({
      where: {
        billId: billId,
        userId: {
          not: 'vender',
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
    return billLog.map((item: any) => ({
      ...item,
      nickName: getUser.find((x) => x.userId === item.userId)?.nickname || '',
    }));
  }

  async findImageWithBillId(billId: string) {
    const data = {};
    const billPack = await this.billPackRepo.findFrist({
      where: { billId: billId },
    });
    if (billPack) {
      const billPackImages = await this.billPackImagesRepo.findMany({
        where: { billPackId: billPack.billPackId },
      });
      data['billPackImages'] = billPackImages;
    }
    const billCheck = await this.billCheckRepo.findFrist({
      where: { billId: billId },
    });
    if (billCheck) {
      const billCheckImages = await this.billCheckImagesRepo.findMany({
        where: { billCheckId: billCheck.billCheckId },
      });
      data['billCheckImages'] = billCheckImages;
    }
    return data;
  }

  async findReportBillVenderWithBillId(billId: string) {
    return await this.billLog.findMany({
      where: {
        billId: billId,
        userId: 'vender',
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }
}
