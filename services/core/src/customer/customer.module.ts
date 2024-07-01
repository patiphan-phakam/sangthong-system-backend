import { Module } from '@nestjs/common';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';
import { CustomerRepo } from './customer.repo';
import { PrismaService } from 'src/prisma/prisma.service';

@Module({
  controllers: [CustomerController],
  providers: [CustomerService, CustomerRepo, PrismaService],
  exports: [CustomerService],
})
export class CustomerModule {}
