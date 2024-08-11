import { Injectable } from '@nestjs/common';
import { BillCheckRepo } from './BillCheck.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillCheckService {
  constructor(private billCheckRepo: BillCheckRepo) {}

  create(userId: string, createRoleDto: Prisma.BillCheckCreateManyInput) {
    return this.billCheckRepo.create({
      data: {
        status: createRoleDto.status,
        bill: { connect: { billId: createRoleDto.billId } },
        userId: userId,
      },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billCheckRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billCheckRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillCheckId(billCheckId: string) {
    return this.billCheckRepo.findFrist({ where: { billCheckId } });
  }

  findByBillId(billId: string) {
    return this.billCheckRepo.findFrist({ where: { billId } });
  }

  update(billId: string, updateRoleDto: Prisma.BillCheckUpdateInput) {
    return this.billCheckRepo.updateMany({
      where: { billId: billId },
      data: updateRoleDto,
    });
  }

  remove(billCheckId: string) {
    return this.billCheckRepo.delete({ where: { billCheckId } });
  }
}
