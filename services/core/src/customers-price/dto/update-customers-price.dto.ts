import { PartialType } from '@nestjs/mapped-types';
import { CreateCustomersPriceDto } from './create-customers-price.dto';

export class UpdateCustomersPriceDto extends PartialType(CreateCustomersPriceDto) {}
