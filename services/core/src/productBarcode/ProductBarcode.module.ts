import { Module } from '@nestjs/common';
import { ProductBarcodeService } from './ProductBarcode.service';
import { ProductBarcodeController } from './ProductBarcode.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ProductBarcodeRepo } from './ProductBarcode.repo';

@Module({
  controllers: [ProductBarcodeController],
  providers: [ProductBarcodeService, ProductBarcodeRepo, PrismaService],
  exports: [ProductBarcodeService],
})
export class ProductBarcodeModule {}
