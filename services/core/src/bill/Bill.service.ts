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
    console.log(query?.date)
    query = query || ({} as any);
    const jsonFilter = [
      query.date && {
        createdAt: {
          lte: new Date(query.date[0]),
          gte: new Date(query.date[1]),
        },
      },
      query.billId && { description: query.billId },
    ].filter(Boolean);

    const whereClause =
      jsonFilter.length > 0 ? { AND: jsonFilter } : ({} as any);

    const data = await this.billRepo.findMany({
      where: whereClause,
      take: take,
      skip: skip,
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
