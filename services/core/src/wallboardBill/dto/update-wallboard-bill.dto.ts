import { PartialType } from '@nestjs/mapped-types';
import { CreateWallboardBillDto } from './create-wallboard-bill.dto';

export class UpdateWallboardBillDto extends PartialType(CreateWallboardBillDto) {}
