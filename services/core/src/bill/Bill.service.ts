import { Injectable } from '@nestjs/common';
import { BillRepo } from './Bill.repo';
import { Prisma } from '@prisma/client';
import { FilterBillDto } from './dto/filter-bill.dto';

@Injectable()
export class BillService {
  constructor(private billRepo: BillRepo) {}
  create(createRoleDto: Prisma.BillCreateInput) {
    return this.billRepo.create({ data: createRoleDto });
  }

  async findAll(query: FilterBillDto, skip: number, take: number) {
    console.log('🚀 ~ BillService ~ findAll ~ query:', query.date);
    console.log('🚀 ~ BillService ~ findAll ~ query:', query.date ? '1' : '2');
    const where: Prisma.BillWhereInput = {
      createdAt: query.date
        ? {
            lte: new Date(query.date[0]),
            gte: new Date(query.date[1]),
          }
        : undefined,
      billId: query.billId ? query.billId : undefined,
      billStatus: { contains: query.billStatus ?? undefined },
      cusId: { contains: query.cusId ?? undefined },
      storeName: { contains: query.storeName ?? undefined },
    };
    console.log('🚀 ~ BillService ~ findAll ~ where:', where);
    const data = await this.billRepo.findMany({
      where,
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billRepo.findMany({
      where,
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  import(createRoleDto: Prisma.BillCreateManyInput) {
    return this.billRepo.createMany({ data: createRoleDto });
  }

  findByBillId(billId: string) {
    return this.billRepo.findFrist({
      where: { billId },
      include: { billDetail: true },
    });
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
