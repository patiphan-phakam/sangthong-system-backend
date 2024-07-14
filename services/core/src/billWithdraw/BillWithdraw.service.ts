import { Injectable } from '@nestjs/common';
import { BillWithdrawRepo } from './BillWithdraw.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillWithdrawService {
  constructor(private billRepo: BillWithdrawRepo) {}
  create(createRoleDto: Prisma.BillWithdrawCreateInput) {
    return this.billRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillWithdrawId(billWithdrawId: string) {
    return this.billRepo.findFrist({ where: { billWithdrawId } });
  }

  update(
    billWithdrawId: string,
    updateRoleDto: Prisma.BillWithdrawUpdateInput,
  ) {
    return this.billRepo.update({
      where: { billWithdrawId },
      data: updateRoleDto,
    });
  }

  remove(billWithdrawId: string) {
    return this.billRepo.delete({ where: { billWithdrawId } });
  }
}
