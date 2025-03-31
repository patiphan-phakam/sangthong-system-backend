import { IsString, IsNumber, IsDecimal } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateBillByVenderMapperDto {
  @IsString()
  billId: string;

  @IsString()
  cusId: string;

  @IsNumber()
  @Type(() => Number)
  totalPrice: Number;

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
  proNumLarge: string;

  @IsString()
  proUnitLarge: string;

  @IsString()
  key: string;

  @IsString()
  billDate: string;

  @IsString()
  proNumLargeCheck: string;

  @IsString()
  proUuid: string;

  @IsString()
  storeName: string;
}

export class CreateBillByVenderDto {
  @IsString()
  bi: string;

  @IsString()
  cus: string;

  @IsNumber()
  @Type(() => Number)
  sum: number;

  @IsString()
  rm?: string;

  @IsString()
  payt: string;

  @IsString()
  payl: string;

  @IsString()
  ui: string;

  @IsString()
  pi: string;

  @IsString()
  pn: string;

  @IsNumber()
  @Type(() => Number)
  qty: number;

  @IsString()
  un: string;

  @IsNumber()
  @Type(() => Number)
  pri: number;

  @IsNumber()
  @Type(() => Number)
  amt: number;

  @IsString()
  ac: string;

  @IsString()
  ad: string;

  @IsDecimal()
  dc: number;

  @IsString()
  de: string;

  @IsString()
  qty3: string;

  @IsString()
  unit3: string;

  @IsString()
  key: string;
}
