import { Module } from '@nestjs/common';
import { CustomerService } from './customer.service';
import { CustomerController } from './customer.controller';
import { CustomerRepo } from './customer.repo';
import { PrismaService } from 'src/prisma/prisma.service';

@Module({
  providers: [CustomerController, CustomerService, CustomerRepo, PrismaService],
  exports: [CustomerService],
})
export class CustomerModule {}
