import { StockSyncService } from 'src/stockSync/stock-sync.service';
import { Module } from '@nestjs/common';
import { BillDetailService } from './BillDetail.service';
import { BillDetailController } from './BillDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillDetailRepo } from './BillDetail.repo';
import { JwtService } from '@nestjs/jwt';
import { ProductRepo } from 'src/product/product.repo';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';

@Module({
  controllers: [BillDetailController],
  providers: [
    BillDetailService,
    BillDetailRepo,
    StockSyncService,
    PrismaService,
    JwtService,
    ProductRepo,
    BillWithdrawDetailRepo,
  ],
  exports: [BillDetailService],
})
export class BillDetailModule {}
