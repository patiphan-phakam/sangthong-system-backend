import { Module } from '@nestjs/common';
import { CustomersTypeService } from './customers-type.service';
import { CustomersTypeController } from './customers-type.controller';

@Module({
  controllers: [CustomersTypeController],
  providers: [CustomersTypeService]
})
export class CustomersTypeModule {}
