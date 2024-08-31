import { Module } from '@nestjs/common';
import { ProductBarcodeService } from './ProductBarcode.service';
import { ProductBarcodeController } from './ProductBarcode.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ProductBarcodeRepo } from './ProductBarcode.repo';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { BillCheckDetailRepo } from 'src/billCheckDetail/BillCheckDetail.repo';

@Module({
  controllers: [ProductBarcodeController],
  providers: [
    ProductBarcodeService,
    BillWithdrawDetailRepo,
    BillCheckDetailRepo,
    ProductBarcodeRepo,
    ProductUnitRepo,
    PrismaService,
  ],
  exports: [ProductBarcodeService],
})
export class ProductBarcodeModule {}
