import { Module } from '@nestjs/common';
import { ShelfProductService } from './ShelfProduct.service';
import { ShelfProductController } from './ShelfProduct.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ShelfProductRepo } from './ShelfProduct.repo';

@Module({
  controllers: [ShelfProductController],
  providers: [ShelfProductService, ShelfProductRepo, PrismaService],
  exports: [ShelfProductService],
})
export class ShelfProductModule {}
