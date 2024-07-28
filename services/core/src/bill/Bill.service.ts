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
    query = query || ({} as any);
    const { search } = query;

    console.log('🚀 ~ BillService ~ findAll ~ search:', search);
    const jsonFilter = [
      query.date && {
        createdAt: {
          lte: new Date(query.date[0]),
          gte: new Date(query.date[1]),
        },
      },
      query.billId && { billId: { contains: query.billId } },
      query.cusId && { cusId: { contains: query.cusId } },
      query.storeName && { storeName: { contains: query.storeName } },
      query.billStatus && { billStatus: { contains: query.billStatus } },
    ].filter(Boolean);
    console.log(jsonFilter);
    const whereClause =
      jsonFilter.length > 0 ? { AND: jsonFilter } : ({} as any);

    const data = await this.billRepo.findMany({
      where: whereClause,
      take: take,
      skip: skip,
      include: { billDetail: true },
      orderBy: { id: 'asc' },
    });
    const total = await this.billRepo.count({
      where: whereClause,
    });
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
