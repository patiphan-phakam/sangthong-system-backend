import { Injectable } from '@nestjs/common';
import { BillRepo } from '../bill/Bill.repo';
import { UserRepo } from '../user/User.repo';

@Injectable()
export class ReportBillService {
  constructor(private billRepo: BillRepo, private userRepo: UserRepo) {}
  async findReportBIllLog(query: object, skip: number, take: number) {
    // const dateToday = query.date ?? dayjs().format('YYYY-MM-DD');
    // console.log(
    //   '🚀 ~ ReportBillService ~ findReportBIllLog ~ dateToday:',
    //   dateToday,
    // );
    // const startDate = dayjs(dateToday).startOf('day').toDate();
    // const endDate = dayjs(dateToday).endOf('day').toDate();
    // let where: any = {
    //   ...(dateToday && {
    //     createdAt: {
    //       gte: startDate,
    //       lte: endDate,
    //     },
    //   }),
    //   ...(query.storeId && { cusIdMembersoft: { contains: query.storeId } }),
    //   ...(query.storeName && { storeName: { contains: query.storeName } }),
    // };
    const bill = await this.billRepo.findMany({
      where: { ...query, billStatus: 'COMPLETE' },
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
      where: { ...query, billStatus: 'COMPLETE' },
    });

    const getUser = await this.userRepo.findMany({});

    const data = bill.map((item: any) => {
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
            };
          }
        }
      }
      return dataRes;
    });

    return {
      data: data,
      total: total,
    };
  }
}
