import { Module } from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { OrderRepo } from './order.repo';

@Module({
  controllers: [OrderController],
  providers: [OrderService, OrderRepo, PrismaService],
  exports: [OrderService],
})
export class OrderModule {}
