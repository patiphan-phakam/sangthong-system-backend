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
  constructor(private readonly billWithdrawService: BillWithdrawService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillWithdrawCreateInput) {
    return this.billWithdrawService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billWithdrawService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':billId')
  findByBillWithdrawId(@Param('billId') billId: string) {
    return this.billWithdrawService.findByBillWithdrawId(billId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billWithdrawService.findByBillId(billId);
  }

  @Patch(':billId')
  update(
    @Param('billId') billId: string,
    @Body() updateRoleDto: Prisma.BillWithdrawUpdateInput,
  ) {
    return this.billWithdrawService.update(billId, updateRoleDto);
  }

  @Delete(':billId')
  remove(@Param('billId') billId: string) {
    return this.billWithdrawService.remove(billId);
  }
}
