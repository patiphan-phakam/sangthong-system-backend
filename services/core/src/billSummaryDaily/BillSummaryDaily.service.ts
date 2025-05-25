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

  async findAll() {
    return await this.billSummaryDailyRepo.findMany({});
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
