import { Injectable } from '@nestjs/common';
import { BillRepo } from '../bill/Bill.repo';
import { UserRepo } from '../user/User.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';

@Injectable()
export class ReportBillService {
  constructor(
    private billRepo: BillRepo,
    private userRepo: UserRepo,
    private billLog: BillLogRepo,
  ) {}
  async findReportBill(query: any, skip: number, take: number) {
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
      billStatus: 'COMPLETE',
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
      orderBy: { id: 'desc' },
    });

    const total = await this.billRepo.count({
      where: where,
    });

    const getUser = await this.userRepo.findMany({});

    let data = bill.map((item: any) => {
      let dataRes: any = { ...item };
      if (item.billCheck) {
        const user = item.billCheck[0];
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
      if (item.billWithdraw) {
        const user = item.billWithdraw[0];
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
    });
    return billLog.map((item: any) => ({
      ...item,
      nickName: getUser.find((x) => x.userId === item.userId)?.nickname || '',
    }));
  }

  async findReportBillVenderWithBillId(billId: string) {
    return await this.billLog.findMany({
      where: {
        billId: billId,
        userId: 'vender',
      },
    });
  }
}
