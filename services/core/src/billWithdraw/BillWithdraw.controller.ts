import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import { BillWithdrawService } from './BillWithdraw.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('bill-withdraw')
export class BillWithdrawController {
  constructor(private readonly billService: BillWithdrawService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillWithdrawCreateInput) {
    return this.billService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':billId')
  findByBillWithdrawId(@Param('billId') billId: string) {
    return this.billService.findByBillWithdrawId(billId);
  }

  @Patch(':billId')
  update(
    @Param('billId') billId: string,
    @Body() updateRoleDto: Prisma.BillWithdrawUpdateInput,
  ) {
    return this.billService.update(billId, updateRoleDto);
  }

  @Delete(':billId')
  remove(@Param('billId') billId: string) {
    return this.billService.remove(billId);
  }
}
