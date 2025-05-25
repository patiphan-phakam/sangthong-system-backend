import { Injectable } from '@nestjs/common';
import { BillSummaryDailyRepo } from './BillSummaryDaily.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillSummaryDailyService {
  constructor(private billSummaryDailyRepo: BillSummaryDailyRepo) {}
  create(createRoleDto: Prisma.BillSummaryDailyCreateInput) {
    return this.billSummaryDailyRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billSummaryDailyRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billSummaryDailyRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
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
