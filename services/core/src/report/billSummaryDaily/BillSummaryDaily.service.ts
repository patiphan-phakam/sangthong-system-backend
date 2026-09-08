import { Injectable } from '@nestjs/common';
import { BillSummaryDailyRepo } from './BillSummaryDaily.repo';
import { Prisma } from '@prisma/client';
import * as dayjs from 'dayjs';
import { UserRepo } from 'src/user/user.repo';
import { getUserProfile } from 'src/utils/map-model/user-model';

@Injectable()
export class BillSummaryDailyService {
  constructor(
    private billSummaryDailyRepo: BillSummaryDailyRepo,
    private userRepo: UserRepo,
  ) {}
  create(createRoleDto: Prisma.BillSummaryDailyCreateInput) {
    return this.billSummaryDailyRepo.create({
      data: createRoleDto,
    });
  }

  // async findAll(
  //   query: { userId: string; date: string[] },
  //   skip: number,
  //   take: number,
  //   sorter: { field: string; order: 'asc' | 'desc' },
  // ) {

  //   const data = await this.billSummaryDailyRepo.findMany({
  //     where: {
  //       ...query,
  //       date: {
  //         gte: dayjs(query?.date[0]).startOf('day').toISOString(),
  //         lte: dayjs(query?.date[1]).endOf('day').toISOString(),
  //       },
  //     },
  //     take: take,
  //     skip: skip,
  //     orderBy: { [sorter.field]: sorter.order },
  //   });

  //   const result = await this.billSummaryDailyRepo.findMany({
  //     where: {
  //       ...query,
  //       date: {
  //         gte: dayjs(query?.date[0]).startOf('day').toISOString(),
  //         lte: dayjs(query?.date[1]).endOf('day').toISOString(),
  //       },
  //     },
  //   });
  //   const total = result.length ?? 0;
  //   const userIds = data.map((item) => item.userId);
  //   const uniqueUserIds = Array.from(new Set(userIds));
  //   const users = await this.userRepo.findMany({
  //     where: {
  //       userId: { in: uniqueUserIds },
  //     },
  //   });
  //   return {
  //     data: data.map((item) => ({
  //       ...item,
  //       user:
  //         getUserProfile(users.find((user) => user.userId === item.userId)) ??
  //         undefined,
  //     })),
  //     total,
  //   };
  // }
  async findAll(
    query: { userId: string; date: string[] },
    skip: number,
    take: number,
    sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    const commonWhereCondition = {
      ...query,
      date: {
        gte: dayjs(query?.date[0]).startOf('day').toISOString(),
        lte: dayjs(query?.date[1]).endOf('day').toISOString(),
      },
    };

    // กำหนดฟิลด์ที่ต้องการแปลงเป็นตัวเลขก่อนการเรียงลำดับ (ถ้าเก็บเป็น string)
    const numericFields = ['pack', 'withdraw', 'check']; // ตัวอย่าง:

    let data: any[];
    let total: number;

    if (numericFields.includes(sorter.field)) {
      const allMatchingData = await this.billSummaryDailyRepo.findMany({
        where: commonWhereCondition,
      });
      total = allMatchingData.length ?? 0;

      let sortedData = [...allMatchingData];
      sortedData.sort((a, b) => {
        let valA: any = a[sorter.field];
        let valB: any = b[sorter.field];
        valA = parseFloat(valA); // แปลงเป็นตัวเลข
        valB = parseFloat(valB); // แปลงเป็นตัวเลข

        if (valA < valB) {
          return sorter.order === 'asc' ? -1 : 1;
        }
        if (valA > valB) {
          return sorter.order === 'asc' ? 1 : -1;
        }
        return 0;
      });
      data = sortedData.slice(skip, skip + take);
    } else {
      data = await this.billSummaryDailyRepo.findMany({
        where: commonWhereCondition,
        take: take,
        skip: skip,
        orderBy: { [sorter.field]: sorter.order },
      });

      const resultCount = await this.billSummaryDailyRepo.count({
        where: commonWhereCondition,
      });
      total = resultCount ?? 0;
    }

    const userIds = data.map((item) => item.userId);
    const uniqueUserIds = Array.from(new Set(userIds));
    const users = await this.userRepo.findMany({
      where: {
        userId: { in: uniqueUserIds },
      },
    });

    return {
      data: data.map((item) => ({
        ...item,
        user:
          getUserProfile(users.find((user) => user.userId === item.userId)) ??
          undefined,
      })),
      total,
    };
  }

  update(bsdId: string, updateRoleDto: Prisma.BillSummaryDailyUpdateInput) {
    return this.billSummaryDailyRepo.update({
      where: { bsdId },
      data: updateRoleDto,
    });
  }

  remove(bsdId: string) {
    return this.billSummaryDailyRepo.delete({ where: { bsdId } });
  }
}
