import { Injectable } from '@nestjs/common';
import { BillDetailRepo } from './BillDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillDetailService {
  constructor(private billRepo: BillDetailRepo) {}
  create(createRoleDto: Prisma.BillDetailCreateInput) {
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

  findByBillDetailId(billDetailId: string) {
    return this.billRepo.findFrist({ where: { billDetailId } });
  }

  update(billDetailId: string, updateRoleDto: Prisma.BillDetailUpdateInput) {
    return this.billRepo.update({
      where: { billDetailId },
      data: updateRoleDto,
    });
  }

  remove(billDetailId: string) {
    return this.billRepo.delete({ where: { billDetailId } });
  }
}
