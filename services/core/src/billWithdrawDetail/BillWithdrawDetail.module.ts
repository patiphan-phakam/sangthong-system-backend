import { Module } from '@nestjs/common';
import { BillWithdrawDetailService } from './BillWithdrawDetail.service';
import { BillWithdrawDetailController } from './BillWithdrawDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillWithdrawDetailRepo } from './BillWithdrawDetail.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { ProductRepo } from 'src/product/product.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';

@Module({
  controllers: [BillWithdrawDetailController],
  providers: [
    BillWithdrawDetailService,
    BillDetailRepo,
    BillWithdrawDetailRepo,
    PrismaService,
    BillWithdrawDetailRepo,
    PrismaService,
    ProductRepo,
    ProductUnitRepo
  ],
  exports: [BillWithdrawDetailService],
})
export class BillWithdrawDetailModule {}
