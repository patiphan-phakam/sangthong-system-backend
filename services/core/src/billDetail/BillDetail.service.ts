import { Injectable } from '@nestjs/common';
import { BillDetailRepo } from './BillDetail.repo';
import { Prisma } from '@prisma/client';
import { FilterBillDetailDto } from './dto/filter-bill-detail.dto';

@Injectable()
export class BillDetailService {
  constructor(private billDetailRepo: BillDetailRepo) {}
  create(createRoleDto: Prisma.BillDetailCreateInput) {
    return this.billDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: FilterBillDetailDto, skip: number, take: number) {
    query = query || ({} as any);
    const jsonFilter = [
      query.date && {
        createdAt: {
          lte: new Date(query.date[0]),
          gte: new Date(query.date[1]),
        },
      },
      query.billId && { billId: query.billId },
    ].filter(Boolean);

    const whereClause =
      jsonFilter.length > 0 ? { AND: jsonFilter } : ({} as any);

    const data = await this.billDetailRepo.findMany({
      where: whereClause,
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const count = await this.billDetailRepo.count({
      where: whereClause,
    });
    return {
      data,
      count,
    };
  }

  findBySearch(query: string) {
    // return this.billDetailRepo.findMany({
    //   where: whereClause,
    //   orderBy: { id: 'asc' },
    // });
  }

  findByBillDetailId(billDetailId: string) {
    return this.billDetailRepo.findFrist({ where: { billDetailId } });
  }

  findByBillId(billId: string) {
    return this.billDetailRepo.findFrist({ where: { billId } });
  }

  update(billDetailId: string, updateRoleDto: Prisma.BillDetailUpdateInput) {
    return this.billDetailRepo.update({
      where: { billDetailId },
      data: updateRoleDto,
    });
  }

  remove(billDetailId: string) {
    return this.billDetailRepo.delete({ where: { billDetailId } });
  }

  async validateProductNum(billDetailId: string, proNum: number) {
    const checkProNum = await this.billDetailRepo.findFrist({
      where: { billDetailId },
      select: { proNum: true },
    });
    if (+checkProNum.proNum !== proNum) {
      return {
        statusCode: 200,
        message: 'จำนวนใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }

  async validateProductUnit(billDetailId: string, proUnit: string) {
    const checkProUnit = await this.billDetailRepo.findFrist({
      where: { billDetailId },
      select: { proUnit: true },
    });
    console.log(checkProUnit.proUnit)
    console.log(proUnit)
    if (checkProUnit.proUnit !== proUnit) {
      return {
        statusCode: 200,
        message: 'หน่วยใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }
}
