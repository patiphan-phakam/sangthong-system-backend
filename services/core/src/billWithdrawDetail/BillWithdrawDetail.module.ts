import { Module } from '@nestjs/common';
import { BillWithdrawDetailService } from './BillWithdrawDetail.service';
import { BillWithdrawDetailController } from './BillWithdrawDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillWithdrawDetailRepo } from './BillWithdrawDetail.repo';
import { ProductRepo } from 'src/product/product.repo';

@Module({
  controllers: [BillWithdrawDetailController],
  providers: [
    BillWithdrawDetailService,
    BillWithdrawDetailRepo,
    PrismaService,
    ProductRepo,
  ],
  exports: [BillWithdrawDetailService],
})
export class BillWithdrawDetailModule {}
