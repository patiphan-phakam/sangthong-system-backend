import {
  IsString,
  IsNumber,
  IsNotEmpty,
  IsOptional,
  IsDecimal,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateBillByVenderDto {
  @IsString()
  billId: string;

  @IsString()
  cusId: string;

  @IsNumber()
  @Type(() => Number)
  totalPrice: number;

  @IsString()
  remark?: string;

  @IsString()
  paymentType: string;

  @IsString()
  paymentPeriod: string;

  @IsString()
  userId: string;

  @IsString()
  proId: string;

  @IsString()
  proName: string;

  @IsNumber()
  @Type(() => Number)
  proNum: number;

  @IsString()
  proUnit: string;

  @IsNumber()
  @Type(() => Number)
  proPrice: number;

  @IsNumber()
  @Type(() => Number)
  proPriceTotal: number;

  @IsString()
  action: string;

  @IsString()
  address: string;

  @IsDecimal()
  discount: number;

  @IsString()
  deliveryStatus: string;

  @IsString()
  key: string;
}
