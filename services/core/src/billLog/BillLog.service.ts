import { Injectable } from '@nestjs/common';
import { BillLogRepo } from './BillLog.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillLogService {
  constructor(private billLogRepo: BillLogRepo) {}
  create(
    createRoleDto: Prisma.BillLogCreateManyInput,
    userId: string,
    username: string,
  ) {
    return this.billLogRepo.create({
      data: { ...createRoleDto, userId: userId, username: username },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billLogRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billLogRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillLogId(billLogId: string) {
    return this.billLogRepo.findFrist({ where: { billLogId } });
  }

  findByBillId(billId: string) {
    return this.billLogRepo.findFrist({ where: { billId } });
  }

  update(billLogId: string, updateRoleDto: Prisma.BillLogUpdateInput) {
    return this.billLogRepo.update({
      where: { billLogId },
      data: updateRoleDto,
    });
  }

  remove(billLogId: string) {
    return this.billLogRepo.delete({ where: { billLogId } });
  }
}
