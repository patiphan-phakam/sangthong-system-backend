import { Module } from '@nestjs/common';
import { BillPackService } from './BillPack.service';
import { BillPackController } from './BillPack.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillPackRepo } from './BillPack.repo';

@Module({
  controllers: [BillPackController],
  providers: [BillPackService, BillPackRepo, PrismaService],
  exports: [BillPackService],
})
export class BillPackModule {}
