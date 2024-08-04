import { Module } from '@nestjs/common';
import { CustomersTypeController } from './customersType.controller';
import { CustomersTypeService } from './customersType.service';
import { CustomersTypeRepo } from './customersType.repo';
import { PrismaService } from 'src/prisma/prisma.service';

@Module({
  controllers: [CustomersTypeController],
  providers: [CustomersTypeService, CustomersTypeRepo, PrismaService],
  exports: [CustomersTypeService],
})
export class CustomersTypeModule {}
