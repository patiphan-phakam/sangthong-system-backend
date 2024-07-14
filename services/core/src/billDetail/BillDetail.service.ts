import { Injectable } from '@nestjs/common';
import { BillDetailRepo } from './BillDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillDetailService {
  constructor(private billDetailRepo: BillDetailRepo) {}
  create(createRoleDto: Prisma.BillDetailCreateInput) {
    return this.billDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillDetailId(billDetailId: string) {
    return this.billDetailRepo.findFrist({ where: { billDetailId } });
  }

  findByBillId(billId: string) {
    return this.billDetailRepo.findFrist({ where: { billId } });
  }

  update(billDetailId: string, updateRoleDto: Prisma.BillDetailUpdateInput) {
    return this.billDetailRepo.update({
      where: { billDetailId },
      data: updateRoleDto,
    });
  }

  remove(billDetailId: string) {
    return this.billDetailRepo.delete({ where: { billDetailId } });
  }
}
