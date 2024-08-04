import { Module } from '@nestjs/common';
import { CustomersPriceController } from './customersPrice.controller';
import { CustomersPriceService } from './customersPrice.service';
import { CustomersPriceRepo } from './customersPrice.repo';
import { PrismaService } from 'src/prisma/prisma.service';

@Module({
  controllers: [CustomersPriceController],
  providers: [CustomersPriceService, CustomersPriceRepo, PrismaService],
  exports: [CustomersPriceService],
})
export class CustomersPriceModule {}
