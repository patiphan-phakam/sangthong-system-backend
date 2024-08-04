import { Module } from '@nestjs/common';
import { CustomersPriceService } from './customers-price.service';
import { CustomersPriceController } from './customers-price.controller';

@Module({
  controllers: [CustomersPriceController],
  providers: [CustomersPriceService]
})
export class CustomersPriceModule {}
