import { Injectable } from '@nestjs/common';
import { BillSummaryRepo } from './billSummary.repo';
import { Prisma } from '@prisma/client';
import * as dayjs from 'dayjs';

@Injectable()
export class BillSummaryService {
  constructor(private billSummaryRepo: BillSummaryRepo) {}
  create(createRoleDto: Prisma.BillSummaryCreateInput) {
    return this.billSummaryRepo.create({
      data: createRoleDto,
    });
  }

  async findWithDate(startDate: Date, endDate: Date) {
    return await this.billSummaryRepo.findMany({
      where: {
        date: {
          gte: new Date(startDate),
          lte: new Date(endDate),
        },
      },
    });
  }

  async findAll() {
    return await this.billSummaryRepo.findMany({});
  }

  async findById(bsId: string) {
    return await this.billSummaryRepo.findFrist({
      where: {
        bsId,
      },
    });
  }

  update(bsId: string, updateRoleDto: Prisma.BillSummaryUpdateInput) {
    return this.billSummaryRepo.update({
      where: { bsId },
      data: updateRoleDto,
    });
  }

  async delete(bsId: string) {
    return await this.billSummaryRepo.delete({
      where: { bsId },
    });
  }
}
