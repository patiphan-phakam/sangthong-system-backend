import { Injectable } from '@nestjs/common';
import { BillRepo } from './Bill.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillService {
  constructor(private billRepo: BillRepo) {}
  create(createRoleDto: Prisma.BillCreateInput) {
    return this.billRepo.create({ data: createRoleDto });
  }

  import(createRoleDto: Prisma.BillCreateManyInput) {
    return this.billRepo.createMany({ data: createRoleDto });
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

  findByBillId(billId: string) {
    return this.billRepo.findFrist({ where: { billId } });
  }

  update(billId: string, updateRoleDto: Prisma.BillUpdateInput) {
    return this.billRepo.update({
      where: { billId },
      data: updateRoleDto,
    });
  }

  remove(billId: string) {
    return this.billRepo.delete({ where: { billId } });
  }
}
