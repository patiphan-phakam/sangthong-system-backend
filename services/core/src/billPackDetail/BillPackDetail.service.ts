import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BillPackDetailRepo } from './BillPackDetail.repo';

@Injectable()
export class BillPackDetailService {
  constructor(private billPackDetailRepo: BillPackDetailRepo) {}
  create(createRoleDto: Prisma.BillPackDetailCreateInput) {
    return this.billPackDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billPackDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billPackDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillPackDetailId(bcdId: string) {
    return this.billPackDetailRepo.findFrist({ where: { bcdId } });
  }

  findByBillId(billId: string) {
    return this.billPackDetailRepo.findFrist({ where: { billId } });
  }

  update(bcdId: string, updateRoleDto: Prisma.BillPackDetailUpdateInput) {
    return this.billPackDetailRepo.update({
      where: { bcdId },
      data: updateRoleDto,
    });
  }

  remove(bcdId: string) {
    return this.billPackDetailRepo.delete({ where: { bcdId } });
  }
}
