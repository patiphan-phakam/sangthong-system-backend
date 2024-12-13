import { Injectable } from '@nestjs/common';
import { BillCheckDetailRepo } from './BillCheckDetail.repo';
import { Prisma, BillCheckDetail } from '@prisma/client';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { FilterBillCheckDetailDto } from './dto/filter-bill-detail.dto';
import { ProductRepo } from 'src/product/product.repo';

@Injectable()
export class BillCheckDetailService {
  constructor(
    private billCheckDetailRepo: BillCheckDetailRepo,
    private productUnitRepo: ProductUnitRepo,
    private billDetailRepo: BillDetailRepo,
    private productRepo: ProductRepo,
  ) {}

  async startBill(billId: string) {
    const billDetail = await this.billDetailRepo.findMany({
      where: { billId },
    });
    return this.billCheckDetailRepo.createMany({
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

  create(createRoleDto: Prisma.BillCheckDetailCreateInput) {
    return this.billCheckDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: FilterBillCheckDetailDto, skip: number, take: number) {
    return this.findAllByQuery(query, skip, take);
  }
  async findAllNoPage(query: FilterBillCheckDetailDto) {
    return this.findAllByQuery(query, undefined, undefined);
  }
  async findAllByQuery(
    query: FilterBillCheckDetailDto,
    skip: number | undefined,
    take: number | undefined,
  ) {
    const querys = query || ({} as any);
    const search = querys.search ?? undefined;

    if (!search) {
      const data = await this.billCheckDetailRepo.findMany({
        where: { ...querys },
        ...(take && { take: take }),
        ...(skip && { skip: skip }),
        orderBy: { id: 'asc' },
      });
      const result = await this.billCheckDetailRepo.findMany({
        where: { ...querys },
      });
      const proIds = new Set(data.map((bill: BillCheckDetail) => bill.proId));
      const listProId = Array.from(proIds);
      const whereProduct: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdList = await this.productRepo.findMany({
        where: whereProduct,
      });
      const total = result.length ?? 0;
      return {
        data: data.map((bill: BillCheckDetail) => ({
          ...bill,
          proImage: productIdList.find((item) => item.proId === bill.proId)
            ? productIdList.find((item) => item.proId === bill.proId).image
            : null,
        })),
        total,
      };
    }
    const data = await this.billCheckDetailRepo.findMany({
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
      proId: { in: data.map((bill: BillCheckDetail) => bill.proId) },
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
      data: searchData.map((bill: BillCheckDetail) => ({
        ...bill,
        proImage:
          productIdList.find((item) => item.proId === bill.proId).image ?? '',
      })),
    };
  }

  findByBillCheckDetailId(bcdId: string) {
    return this.billCheckDetailRepo.findFrist({ where: { bcdId } });
  }

  findByBillId(billId: string) {
    return this.billCheckDetailRepo.findFrist({ where: { billId } });
  }

  update(bcdId: string, updateRoleDto: Prisma.BillCheckDetailUpdateInput) {
    return this.billCheckDetailRepo.update({
      where: { bcdId },
      data: updateRoleDto,
    });
  }

  remove(bcdId: string) {
    return this.billCheckDetailRepo.delete({ where: { bcdId } });
  }

  reset(billId: string) {
    return this.billCheckDetailRepo.updateMany({
      where: { billId },
      data: {
        status: 'NEW',
      },
    });
  }

  async validateDuplicate(bcdId: string) {
    const count = await this.billCheckDetailRepo.count({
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
    const checkProNum = await this.billCheckDetailRepo.findFrist({
      where: { bcdId },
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

  async validateProductUnit(bcdId: string, proId: string, proUnitId: string) {
    const productUnit = await this.productUnitRepo.findFrist({
      where: { id: +proUnitId },
      select: { unitName: true },
    });
    const checkProUnit = await this.billCheckDetailRepo.findFrist({
      where: { bcdId },
      select: { proUnit: true },
    });
    if (String(productUnit.unitName) !== String(checkProUnit.proUnit)) {
      return {
        statusCode: 200,
        message: 'หน่วยใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }

  async validateEndBillCheck(billId: string) {
    const validateData = await this.billCheckDetailRepo.count({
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
