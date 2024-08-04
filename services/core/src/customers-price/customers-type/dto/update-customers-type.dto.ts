import { PartialType } from '@nestjs/mapped-types';
import { CreateCustomersTypeDto } from './create-customers-type.dto';

export class UpdateCustomersTypeDto extends PartialType(CreateCustomersTypeDto) {}
