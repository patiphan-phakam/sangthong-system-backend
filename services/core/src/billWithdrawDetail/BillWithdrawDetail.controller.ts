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
import { BillWithdrawDetailService } from './BillWithdrawDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('bill-withdraw-detail')
export class BillWithdrawDetailController {
  constructor(
    private readonly billWithdrawDetailService: BillWithdrawDetailService,
  ) {}

  @Post('validate_duplicate/:bwddId')
  validateDuplicate(
    @Param('bwddId') bwddId: string,
  ) {
    return this.billWithdrawDetailService.validateDuplicate(bwddId);
  }

  @Post(':billId')
  startBill(@Param('billId') billId: string) {
    return this.billWithdrawDetailService.startBill(billId);
  }

  @Post()
  create(@Body() createRoleDto: Prisma.BillWithdrawDetailCreateManyInput) {
    return this.billWithdrawDetailService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billWithdrawDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':bwddId')
  findByBillWithdrawDetailId(@Param('bwddId') bwddId: string) {
    return this.billWithdrawDetailService.findByBillWithdrawDetailId(bwddId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billWithdrawDetailService.findByBillId(billId);
  }

  @Patch(':bwddId')
  update(
    @Param('bwddId') bwddId: string,
    @Body() updateRoleDto: Prisma.BillWithdrawDetailUpdateInput,
  ) {
    return this.billWithdrawDetailService.update(bwddId, updateRoleDto);
  }

  @Delete(':bwddId')
  remove(@Param('bwddId') bwddId: string) {
    return this.billWithdrawDetailService.remove(bwddId);
  }
}
