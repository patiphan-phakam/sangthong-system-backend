import { Injectable } from '@nestjs/common';
import { BillWithdrawRepo } from './BillWithdraw.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class BillWithdrawService {
  constructor(private billWithdrawRepo: BillWithdrawRepo) {}
  create(userId: string, createRoleDto: Prisma.BillWithdrawCreateManyInput) {
    return this.billWithdrawRepo.create({
      data: {
        status: createRoleDto.status,
        bill: { connect: { billId: createRoleDto.billId } },
        userId: userId,
      },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billWithdrawRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billWithdrawRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillWithdrawId(billWithdrawId: string) {
    return this.billWithdrawRepo.findFrist({ where: { billWithdrawId } });
  }

  findByBillId(billId: string) {
    return this.billWithdrawRepo.findFrist({ where: { billId } });
  }

  update(
    userId: string,
    billId: string,
    updateRoleDto: Prisma.BillWithdrawUpdateInput,
  ) {
    console.log(updateRoleDto)
    return this.billWithdrawRepo.updateMany({
      where: { billId: billId },
      data: {
        userId: userId,
        ...updateRoleDto,
      },
    });
  }

  remove(billWithdrawId: string) {
    return this.billWithdrawRepo.delete({ where: { billWithdrawId } });
  }

  async validateEndBillWithDraw(billId: string) {
    const sql = `select
    count(billd.id)  from bill_detail billd
    left join bill_withdraw_detail bwd on bwd.bill_id = billd.bill_id and bwd.pro_no = billd.pro_no
    where billd.bill_id ='${billId}' and bwd.status is null`;
    const data = await this.billWithdrawRepo.sql(sql);
    if (data[0].count > 0)
      return {
        statusCode: 200,
        message: 'กรุณาเช็คบิลให้ครบถ้วน',
        error: 'Bad Request',
      };
  }
}
