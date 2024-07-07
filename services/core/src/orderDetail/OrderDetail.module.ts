import { Module } from '@nestjs/common';
import { OrderDetailService } from './OrderDetail.service';
import { OrderDetailController } from './OrderDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { OrderDetailRepo } from './OrderDetail.repo';

@Module({
  controllers: [OrderDetailController],
  providers: [OrderDetailService, OrderDetailRepo, PrismaService],
  exports: [OrderDetailService],
})
export class OrderDetailModule {}
