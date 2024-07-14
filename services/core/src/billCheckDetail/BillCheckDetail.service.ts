import { Injectable } from '@nestjs/common';
import { BillCheckDetailRepo } from './BillCheckDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillCheckDetailService {
  constructor(private billCheckDetailRepo: BillCheckDetailRepo) {}
  create(createRoleDto: Prisma.BillCheckDetailCreateInput) {
    return this.billCheckDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billCheckDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billCheckDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillCheckDetailId(bcdId: string) {
    return this.billCheckDetailRepo.findFrist({ where: { bcdId } });
  }

  findByBillId(billId: string) {
    return this.billCheckDetailRepo.findFrist({ where: { billId } });
  }

  update(bcdId: string, updateRoleDto: Prisma.BillCheckDetailUpdateInput) {
    return this.billCheckDetailRepo.update({
      where: { bcdId },
      data: updateRoleDto,
    });
  }

  remove(bcdId: string) {
    return this.billCheckDetailRepo.delete({ where: { bcdId } });
  }
}
