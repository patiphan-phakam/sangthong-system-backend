import { Module } from '@nestjs/common';
import { ProductTypeService } from './ProductType.service';
import { ProductTypeController } from './ProductType.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ProductTypeRepo } from './ProductType.repo';

@Module({
  controllers: [ProductTypeController],
  providers: [ProductTypeService, ProductTypeRepo, PrismaService],
  exports: [ProductTypeService],
})
export class ProductTypeModule {}
