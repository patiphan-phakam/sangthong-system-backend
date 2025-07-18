import { Injectable } from '@nestjs/common';
import { BillLogActionRepo } from './BillLogAction.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillLogActionService {
  constructor(private billLogRepoRepo: BillLogActionRepo) {}
  create(createRoleDto: Prisma.BillLogActionCreateManyInput, userId: string) {
    return this.billLogRepoRepo.create({
      data: { ...createRoleDto, userId: userId },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billLogRepoRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billLogRepoRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillLogActionId(blaId: string) {
    return this.billLogRepoRepo.findFrist({ where: { blaId } });
  }

  findByBillId(billId: string) {
    return this.billLogRepoRepo.findFrist({ where: { billId } });
  }

  update(blaId: string, updateRoleDto: Prisma.BillLogActionUpdateInput) {
    return this.billLogRepoRepo.update({
      where: { blaId },
      data: updateRoleDto,
    });
  }

  remove(blaId: string) {
    return this.billLogRepoRepo.delete({ where: { blaId } });
  }
}
