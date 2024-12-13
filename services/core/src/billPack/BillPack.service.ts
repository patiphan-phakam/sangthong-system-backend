import { Injectable } from '@nestjs/common';
import { BillPackRepo } from './BillPack.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillPackService {
  constructor(private billPackRepo: BillPackRepo) {}
  create(userId: string, createRoleDto: Prisma.BillPackCreateManyInput) {
    return this.billPackRepo.create({
      data: {
        status: createRoleDto.status,
        bill: { connect: { billId: createRoleDto.billId } },
        userId: userId,
      },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billPackRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billPackRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillPackId(billPackId: string) {
    return this.billPackRepo.findFrist({ where: { billPackId } });
  }

  findByBillId(billId: string) {
    return this.billPackRepo.findFrist({ where: { billId } });
  }

  update(billId: string, updateRoleDto: Prisma.BillPackUpdateInput) {
    return this.billPackRepo.updateMany({
      where: { billId: billId },
      data: updateRoleDto,
    });
  }

  remove(billPackId: string) {
    return this.billPackRepo.delete({ where: { billPackId } });
  }
}
