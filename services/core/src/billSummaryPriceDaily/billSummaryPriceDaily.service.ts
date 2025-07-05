import { Injectable } from '@nestjs/common';
import { BillSummaryPriceDailyRepo } from './billSummaryPriceDaily.repo';
import { Prisma } from '@prisma/client';
import * as dayjs from 'dayjs';

@Injectable()
export class BillSummaryPriceDailyService {
  constructor(private billSummaryPriceDailyRepo: BillSummaryPriceDailyRepo) {}
  create(createRoleDto: Prisma.BillSummaryPriceDailyCreateInput) {
    return this.billSummaryPriceDailyRepo.create({
      data: createRoleDto,
    });
  }

  async findWithDate(startDate: Date, endDate: Date) {
    const sDate = dayjs(startDate).startOf('day').toDate();
    const eDate = dayjs(endDate).endOf('day').toDate();
    return await this.billSummaryPriceDailyRepo.findMany({
      where: {
        date: {
          gte: sDate,
          lte: eDate,
        },
      },
    });
  }

  async findAll() {
    return await this.billSummaryPriceDailyRepo.findMany({});
  }

  async findById(bspdId: string) {
    return await this.billSummaryPriceDailyRepo.findFrist({
      where: {
        bspdId,
      },
    });
  }

  update(
    bspdId: string,
    updateRoleDto: Prisma.BillSummaryPriceDailyUpdateInput,
  ) {
    return this.billSummaryPriceDailyRepo.update({
      where: { bspdId },
      data: updateRoleDto,
    });
  }

  async delete(bspdId: string) {
    return await this.billSummaryPriceDailyRepo.delete({
      where: { bspdId },
    });
  }
}
