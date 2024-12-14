import { Injectable } from '@nestjs/common';
import { Prisma, BillPackDetail } from '@prisma/client';
import { BillPackDetailRepo } from './BillPackDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { FilterBillPackDetailDto } from './dto/filter-bill-detail.dto';
import { ProductRepo } from 'src/product/product.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';

@Injectable()
export class BillPackDetailService {
  constructor(
    private billPackDetailRepo: BillPackDetailRepo,
    private productUnitRepo: ProductUnitRepo,
    private productRepo: ProductRepo,
    private billDetailRepo: BillDetailRepo,
  ) {}

  async startBill(billId: string) {
    const billDetail = await this.billDetailRepo.findMany({
      where: { billId },
    });
    return this.billPackDetailRepo.createMany({
      data: billDetail.map((item) => ({
        billId: item.billId,
        proName: item.proName,
        proId: item.proId,
        proNum: item.proNum,
        proNo: item.proNo,
        proUnit: item.proUnit,
        proPrice: item.proPrice,
        proPriceTotal: item.proPriceTotal,
        orderNum: item.orderNum,
        status: 'NEW',
        discount: item.discount,
      })),
    });
  }

  create(createRoleDto: Prisma.BillPackDetailCreateInput) {
    return this.billPackDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: FilterBillPackDetailDto, skip: number, take: number) {
    return await this.findAllByQuery(query, skip, take);
  }
  async findAllNopage(query: FilterBillPackDetailDto) {
    return await this.findAllByQuery(query, undefined, undefined);
  }
  async findAllByQuery(
    query: FilterBillPackDetailDto,
    skip: number | undefined,
    take: number | undefined,
  ) {
    const querys = query || ({} as any);
    const search = querys.search ?? undefined;

    if (!search) {
      const data = await this.billPackDetailRepo.findMany({
        where: { ...querys },
        ...(take && { take: take }),
        ...(skip && { skip: skip }),
        orderBy: { id: 'asc' },
      });
      const result = await this.billPackDetailRepo.findMany({
        where: { ...querys },
      });
      const proIds = new Set(data.map((bill: BillPackDetail) => bill.proId));
      const listProId = Array.from(proIds) as string[];
      const whereProduct: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdList = await this.productRepo.findMany({
        where: whereProduct,
      });
      const total = result.length ?? 0;
      return {
        data: data.map((bill: BillPackDetail) => ({
          ...bill,
          proImage: productIdList.find((item) => item.proId === bill.proId)
            ? productIdList.find((item) => item.proId === bill.proId).image
            : null,
        })),
        total,
      };
    }
    const data = await this.billPackDetailRepo.findMany({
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
      proId: { in: data.map((bill: BillPackDetail) => bill.proId) },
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
    const validProIds = new Set(productIdList.map((item) => item.proId));
    const searchData = data.filter((item) => validProIds.has(item.proId));

    return {
      data: searchData.map((bill: BillPackDetail) => ({
        ...bill,
        proImage:
          productIdList.find((item) => item.proId === bill.proId).image ?? '',
      })),
    };
  }
  findByBillPackDetailId(bcdId: string) {
    return this.billPackDetailRepo.findFrist({ where: { bcdId } });
  }

  findByBillId(billId: string) {
    return this.billPackDetailRepo.findFrist({ where: { billId } });
  }

  update(bcdId: string, updateRoleDto: Prisma.BillPackDetailUpdateInput) {
    return this.billPackDetailRepo.update({
      where: { bcdId },
      data: updateRoleDto,
    });
  }

  remove(bcdId: string) {
    return this.billPackDetailRepo.delete({ where: { bcdId } });
  }

  reset(billId: string) {
    return this.billPackDetailRepo.updateMany({
      where: { billId },
      data: {
        status: 'NEW',
      },
    });
  }

  save(billId: string) {
    return this.billPackDetailRepo.updateMany({
      where: {
        billId: billId,
      },
      data: {
        status: 'COMPLETE',
      },
    });
  }

  async validateDuplicate(bcdId: string) {
    const count = await this.billPackDetailRepo.count({
      where: {
        bcdId: bcdId,
        status: 'COMPLETE',
      },
    });
    if (count > 0) {
      return {
        statusCode: 200,
        message: 'มีการลงข้อมูลไปแล้ว',
        error: 'Bad Request',
      };
    }
  }

  async validateProductNum(bcdId: string, proNum: number) {
    const PackProNum = await this.billPackDetailRepo.findFrist({
      where: { bcdId },
      select: { proNum: true },
    });
    if (+PackProNum.proNum !== proNum) {
      return {
        statusCode: 200,
        message: 'จำนวนใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }

  async validateProductUnit(bcdId: string, proId: string, proUnitId: string) {
    const productUnit = await this.productUnitRepo.findFrist({
      where: { id: +proUnitId },
      select: { unitName: true },
    });
    const PackProUnit = await this.billPackDetailRepo.findFrist({
      where: { bcdId },
      select: { proUnit: true },
    });
    if (String(productUnit.unitName) !== String(PackProUnit.proUnit)) {
      return {
        statusCode: 200,
        message: 'หน่วยใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }

  async validateEndBillPack(billId: string) {
    const validateData = await this.billPackDetailRepo.count({
      where: {
        billId: billId,
        status: { in: ['INPROGRESS', 'NEW'] },
      },
    });
    if (validateData > 0)
      return {
        statusCode: 200,
        message: 'กรุณาเช็คบิลให้ครบถ้วน',
        error: 'Bad Request',
      };
  }
}
