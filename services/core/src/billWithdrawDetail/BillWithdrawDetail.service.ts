import { Injectable } from '@nestjs/common';
import { BillWithdrawDetailRepo } from './BillWithdrawDetail.repo';
import { BillWithdraw, BillWithdrawDetail, Prisma } from '@prisma/client';
import { ProductRepo } from 'src/product/product.repo';

@Injectable()
export class BillWithdrawDetailService {
  constructor(
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private productRepo: ProductRepo,
  ) {}
  create(createRoleDto: Prisma.BillWithdrawDetailCreateManyInput) {
    return this.billWithdrawDetailRepo.create({
      data: {
        bill: {
          connect: {
            billId: createRoleDto.billId,
          },
        },
        proName: createRoleDto.proName,
        proId: createRoleDto.proId,
        proNum: createRoleDto.proNum,
        proNo: createRoleDto.proNo,
        proUnit: createRoleDto.proUnit,
        proPrice: createRoleDto.proPrice,
        proPriceTotal: createRoleDto.proPriceTotal,
        orderNum: createRoleDto.orderNum,
        status: 'SUCCESS',
      },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billWithdrawDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billWithdrawDetailRepo.findMany({
      where: { ...query },
    });
    const proIds = new Set(data.map((bill: BillWithdrawDetail) => bill.proId));
    const listProId = Array.from(proIds);
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: listProId },
    };
    const productIdList = await this.productRepo.findMany({
      where: whereProduct,
    });
    const total = result.length ?? 0;
    return {
      data: data.map((bill: BillWithdrawDetail) => ({
        ...bill,
        proImage:
          productIdList.find((item) => item.proId === bill.proId).image ?? '',
      })),
      total,
    };
  }

  findByBillWithdrawDetailId(bwddId: string) {
    return this.billWithdrawDetailRepo.findFrist({ where: { bwddId } });
  }

  async findByBillId(billId: string) {
    const data = await this.billWithdrawDetailRepo.findMany({
      where: { billId },
    });
    const proIds = new Set(data.map((bill: BillWithdrawDetail) => bill.proId));
    const listProId = Array.from(proIds);
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: listProId },
    };
    const productIdList = await this.productRepo.findMany({
      where: whereProduct,
    });
    return {
      data: data.map((bill: BillWithdrawDetail) => ({
        ...bill,
        proImage:
          productIdList.find((item) => item.proId === bill.proId).image ?? '',
      })),
    };
  }

  update(bwddId: string, updateRoleDto: Prisma.BillWithdrawDetailUpdateInput) {
    return this.billWithdrawDetailRepo.update({
      where: { bwddId },
      data: updateRoleDto,
    });
  }

  remove(bwddId: string) {
    return this.billWithdrawDetailRepo.delete({ where: { bwddId } });
  }

  async validateDuplicate(billId: string, proNo: string) {
    const count = await this.billWithdrawDetailRepo.count({
      where: {
        billId: billId,
        proNo: proNo,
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
}
