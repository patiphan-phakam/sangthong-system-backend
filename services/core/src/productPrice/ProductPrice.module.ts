import { Module } from '@nestjs/common';
import { ProductPriceService } from './ProductPrice.service';
import { ProductPriceController } from './ProductPrice.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ProductPriceRepo } from './ProductPrice.repo';

@Module({
  controllers: [ProductPriceController],
  providers: [ProductPriceService, ProductPriceRepo, PrismaService],
  exports: [ProductPriceService],
})
export class ProductPriceModule {}
