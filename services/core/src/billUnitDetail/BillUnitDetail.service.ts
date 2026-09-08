import { Injectable } from '@nestjs/common';
import { BillUnitDetailRepo } from './BillUnitDetail.repo';
import { BillUnitDetail, Prisma } from '@prisma/client';
import { ProductRepo } from 'src/product/product.repo';

@Injectable()
export class BillUnitDetailService {
  constructor(
    private billDetailRepo: BillUnitDetailRepo,
    private productRepo: ProductRepo,
  ) {}

  create(createRoleDto: Prisma.BillUnitDetailCreateInput) {
    return this.billDetailRepo.create({ data: createRoleDto });
  }

  async findAll() {
    return this.billDetailRepo.findAll();
  }

  update(budId: string, updateRoleDto: Prisma.BillUnitDetailUpdateInput) {
    return this.billDetailRepo.update({
      where: { budId },
      data: updateRoleDto,
    });
  }

  remove(budId: string) {
    return this.billDetailRepo.delete({ where: { budId } });
  }
}
