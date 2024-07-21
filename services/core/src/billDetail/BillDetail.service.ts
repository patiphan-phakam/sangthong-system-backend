import { Injectable } from '@nestjs/common';
import { BillDetailRepo } from './BillDetail.repo';
import { BillDetail, Prisma, Product } from '@prisma/client';
import { FilterBillDetailDto } from './dto/filter-bill-detail.dto';
import { ProductRepo } from 'src/product/product.repo';

@Injectable()
export class BillDetailService {
  constructor(
    private billDetailRepo: BillDetailRepo,
    private productRepo: ProductRepo,
  ) {}
  create(createRoleDto: Prisma.BillDetailCreateInput) {
    return this.billDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: FilterBillDetailDto, skip: number, take: number) {
    query = query || ({} as any);
    const { search } = query;
    const where: Prisma.BillDetailWhereInput = {
      createdAt: query.date
        ? {
            lte: new Date(query.date[0]),
            gte: new Date(query.date[1]),
          }
        : undefined,
      billId: query.billId ? query.billId : undefined,
    };
    if (!search) {
      const data = await this.billDetailRepo.findMany({
        where,
        take: take,
        skip: skip,
        orderBy: { id: 'asc' },
      });
      const count = await this.billDetailRepo.count({
        where: where,
      });
      return {
        data,
        count,
      };
    }
    const data = await this.billDetailRepo.findMany({
      where: {
        billId: query.billId ? query.billId : undefined,
      },
    });
    if (data.length === 0) {
      return {
        data: [],
        total: 0,
      };
    }
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: data.map((bill: BillDetail) => bill.proId) },
      OR: [
        { barcode: search ? { contains: search } : undefined },
        {
          nameThai: search ? { contains: search } : undefined,
        },
        {
          nameEnglish: search ? { contains: search } : undefined,
        },
        {
          indications: search ? { contains: search } : undefined,
        },
        {
          proId: search ? { contains: search } : undefined,
        },
      ],
    };
    const productIdList = await this.productRepo.findMany({
      where: whereProduct,
    });

    // Extract proIds from data2
    const validProIds = new Set(productIdList.map((item) => item.proId));

    // Filter data1 based on the extracted proIds
    const filteredData1 = data.filter((item) => validProIds.has(item.proId));
    return {
      data: filteredData1,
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
    console.log(checkProUnit.proUnit);
    console.log(proUnit);
    if (checkProUnit.proUnit !== proUnit) {
      return {
        statusCode: 200,
        message: 'หน่วยใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }
}
