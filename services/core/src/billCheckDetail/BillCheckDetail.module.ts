import { Module } from '@nestjs/common';
import { BillCheckDetailService } from './BillCheckDetail.service';
import { BillCheckDetailController } from './BillCheckDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillCheckDetailRepo } from './BillCheckDetail.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';

@Module({
  controllers: [BillCheckDetailController],
  providers: [
    BillCheckDetailService,
    BillDetailRepo,
    BillCheckDetailRepo,
    ProductUnitRepo,
    PrismaService,
  ],
  exports: [BillCheckDetailService],
})
export class BillCheckDetailModule {}
