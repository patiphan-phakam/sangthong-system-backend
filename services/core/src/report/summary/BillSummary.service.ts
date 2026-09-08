import { Injectable } from '@nestjs/common';
import { BillSummaryDailyRepo } from 'src/report/billSummaryDaily/BillSummaryDaily.repo';
import { Prisma } from '@prisma/client';
import * as dayjs from 'dayjs';
import { UserRepo } from 'src/user/user.repo';
import { getUserProfile } from 'src/utils/map-model/user-model';

@Injectable()
export class BillSummaryService {
  constructor(
    private billSummaryDailyRepo: BillSummaryDailyRepo,
    private userRepo: UserRepo,
  ) {}

  async findAll(
    query: { userId: string; date: string[] },
    skip: number,
    take: number,
    sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    const whereClause = {
      ...query,
      date: {
        gte: dayjs(query?.date[0]).startOf('day').toISOString(),
        lte: dayjs(query?.date[1]).endOf('day').toISOString(),
      },
    };

    const allData = await this.billSummaryDailyRepo.findMany({
      where: whereClause,
    });

    const groupedByUser = allData.reduce((acc, item) => {
      const userId = item.userId;
      if (!acc[userId]) {
        acc[userId] = {
          userId: userId,
          firstName: null,
          lastName: null,
          email: null,
          nickname: null,
          withdraw: '0',
          withdrawItem: 0,
          check: '0',
          checkItem: 0,
          pack: '0',
          packItem: 0,
        };
      }

      acc[userId].withdraw = (
        parseFloat(acc[userId].withdraw) + parseFloat(item.withdraw || '0')
      ).toString();
      acc[userId].withdrawItem += item.withdrawItem || 0;
      acc[userId].check = (
        parseFloat(acc[userId].check) + parseFloat(item.check || '0')
      ).toString();
      acc[userId].checkItem += item.checkItem || 0;
      acc[userId].pack = (
        parseFloat(acc[userId].pack) + parseFloat(item.pack || '0')
      ).toString();
      acc[userId].packItem += item.packItem || 0;

      return acc;
    }, {} as Record<string, any>);

    const uniqueUserIds = Object.keys(groupedByUser);
    const users = await this.userRepo.findMany({
      where: {
        userId: { in: uniqueUserIds },
      },
    });

    const groupedArray = Object.values(groupedByUser).map((group) => {
      const userProfile = getUserProfile(
        users.find((user) => user.userId === group.userId),
      );
      return {
        ...group,
        firstName: userProfile?.firstName || null,
        lastName: userProfile?.lastName || null,
        email: userProfile?.email || null,
        nickname: userProfile?.nickname || null,
      };
    });
    const sortedArray = groupedArray.sort((a, b) => {
      const field = sorter.field;
      const order = sorter.order;

      let valA = a[field];
      let valB = b[field];

      // แปลงเป็นตัวเลขถ้าต้องการ
      const isNumericField = ['pack', 'check', 'withdraw']; // เพิ่ม field ที่ต้อง sort แบบตัวเลข
      if (isNumericField.includes(field)) {
        valA = parseFloat(valA || '0');
        valB = parseFloat(valB || '0');
      }

      if (valA < valB) return order === 'asc' ? -1 : 1;
      if (valA > valB) return order === 'asc' ? 1 : -1;
      return 0;
    });

    const paginatedData = sortedArray.slice(skip, skip + take);

    return {
      data: paginatedData,
      total: groupedArray.length,
    };
  }
}
