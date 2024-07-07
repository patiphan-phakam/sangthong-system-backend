import { Module } from '@nestjs/common';
import { ProductUnitService } from './ProductUnit.service';
import { ProductUnitController } from './ProductUnit.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ProductUnitRepo } from './ProductUnit.repo';

@Module({
  controllers: [ProductUnitController],
  providers: [ProductUnitService, ProductUnitRepo, PrismaService],
  exports: [ProductUnitService],
})
export class ProductUnitModule {}
