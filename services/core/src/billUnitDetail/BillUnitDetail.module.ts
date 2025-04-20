import { Module } from '@nestjs/common';
import { BillUnitDetailService } from './BillUnitDetail.service';
import { BillUnitDetailController } from './BillUnitDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillUnitDetailRepo } from './BillUnitDetail.repo';
import { JwtService } from '@nestjs/jwt';
import { ProductRepo } from 'src/product/product.repo';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';

@Module({
  controllers: [BillUnitDetailController],
  providers: [
    BillUnitDetailService,
    BillUnitDetailRepo,
    PrismaService,
    JwtService,
    ProductRepo,
    BillWithdrawDetailRepo,
  ],
  exports: [BillUnitDetailService],
})
export class BillUnitDetailModule {}
