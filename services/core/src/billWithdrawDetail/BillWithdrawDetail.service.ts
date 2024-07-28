import { Injectable } from '@nestjs/common';
import { BillWithdrawDetailRepo } from './BillWithdrawDetail.repo';
import { Prisma } from '@prisma/client';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';

@Injectable()
export class BillWithdrawDetailService {
  constructor(
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private billDetailRepo: BillDetailRepo,
  ) {}

  async startBill(billId: string) {
    const billDetail = await this.billDetailRepo.findMany({
      where: { billId },
    });
    return this.billWithdrawDetailRepo.createMany({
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
      })),
    });
  }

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
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillWithdrawDetailId(bwddId: string) {
    return this.billWithdrawDetailRepo.findFrist({ where: { bwddId } });
  }

  findByBillId(billId: string) {
    return this.billWithdrawDetailRepo.findFrist({ where: { billId } });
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

  async validateDuplicate(bwddId: string) {
    const count = await this.billWithdrawDetailRepo.count({
      where: {
        bwddId: bwddId,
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
