import { Injectable } from '@nestjs/common';
import { BillCheckDetailRepo } from './BillCheckDetail.repo';
import { Prisma } from '@prisma/client';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';

@Injectable()
export class BillCheckDetailService {
  constructor(
    private billCheckDetailRepo: BillCheckDetailRepo,
    private productUnitRepo: ProductUnitRepo,
    private billDetailRepo: BillDetailRepo,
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

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billCheckDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billCheckDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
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

  async validateEndBillWithDraw(billId: string) {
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
