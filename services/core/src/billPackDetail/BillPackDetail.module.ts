import { Module } from '@nestjs/common';
import { BillPackDetailService } from './BillPackDetail.service';
import { BillPackDetailController } from './BillPackDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillPackDetailRepo } from './BillPackDetail.repo';
import { ProductRepo } from 'src/product/product.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';

@Module({
  controllers: [BillPackDetailController],
  providers: [
    BillPackDetailService,
    BillPackDetailRepo,
    PrismaService,
    ProductRepo,
    ProductUnitRepo,
    BillDetailRepo,
  ],
  exports: [BillPackDetailService],
})
export class BillPackDetailModule {}
