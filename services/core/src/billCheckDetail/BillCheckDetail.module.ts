import { Module } from '@nestjs/common';
import { BillCheckDetailService } from './BillCheckDetail.service';
import { BillCheckDetailController } from './BillCheckDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillCheckDetailRepo } from './BillCheckDetail.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { ProductRepo } from 'src/product/product.repo';
import { ShelfProductRepo } from 'src/shelfProduct/ShelfProduct.repo';
import { ProductBarcodeRepo } from 'src/productBarcode/ProductBarcode.repo';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';
import { BillUnitDetailRepo } from 'src/billUnitDetail/BillUnitDetail.repo';
import { BillRepo } from 'src/bill/Bill.repo';

@Module({
  controllers: [BillCheckDetailController],
  providers: [
    BillCheckDetailService,
    BillDetailRepo,
    BillCheckDetailRepo,
    ProductBarcodeRepo,
    ProductUnitRepo,
    PrismaService,
    ProductRepo,
    ShelfProductRepo,
    BillWithdrawDetailRepo,
    BillRepo,
    BillUnitDetailRepo,
  ],
  exports: [BillCheckDetailService],
})
export class BillCheckDetailModule {}
