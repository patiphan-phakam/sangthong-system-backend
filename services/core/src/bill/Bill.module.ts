import { Module } from '@nestjs/common';
import { BillService } from './Bill.service';
import { BillController } from './Bill.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillRepo } from './Bill.repo';

@Module({
  controllers: [BillController],
  providers: [BillService, BillRepo, PrismaService],
  exports: [BillService],
})
export class BillModule {}
