import { Module } from '@nestjs/common';
import { TransportationLineCustomerService } from './TransportationLineCustomer.service';
import { TransportationLineCustomerController } from './TransportationLineCustomer.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportationLineCustomerRepo } from './TransportationLineCustomer.repo';

@Module({
  controllers: [TransportationLineCustomerController],
  providers: [
    TransportationLineCustomerService,
    TransportationLineCustomerRepo,
    PrismaService,
  ],
  exports: [TransportationLineCustomerService],
})
export class TransportationLineCustomerModule {}
