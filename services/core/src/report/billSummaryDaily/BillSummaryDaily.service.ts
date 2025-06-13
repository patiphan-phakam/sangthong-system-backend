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

  async findAll(
    query: { userId: string; date: string[] },
    skip: number,
    take: number,
    sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    const orderBy: Prisma.BillSummaryDailyOrderByWithRelationInput[] =
      sorter?.field
        ? [{ [sorter.field]: sorter.order as Prisma.SortOrder }, { id: 'asc' }]
        : [{ id: 'asc' }];
    const data = await this.billSummaryDailyRepo.findMany({
      where: {
        ...query,
        date: {
          gte: dayjs(query?.date[0]).startOf('day').toISOString(),
          lte: dayjs(query?.date[1]).endOf('day').toISOString(),
        },
      },
      take: take,
      skip: skip,
      // orderBy: { [sorter.field]: sorter.order },
      orderBy,
    });

    const result = await this.billSummaryDailyRepo.findMany({
      where: {
        ...query,
        date: {
          gte: dayjs(query?.date[0]).startOf('day').toISOString(),
          lte: dayjs(query?.date[1]).endOf('day').toISOString(),
        },
      },
    });
    const total = result.length ?? 0;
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
