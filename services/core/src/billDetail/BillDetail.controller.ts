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
import { BillDetailService } from './BillDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('bill-detail')
export class BillDetailController {
  constructor(private readonly billDetailService: BillDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillDetailCreateInput) {
    return this.billDetailService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':billDetailId')
  findByBillDetailId(@Param('billDetailId') billDetailId: string) {
    return this.billDetailService.findByBillDetailId(billDetailId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billDetailService.findByBillId(billId);
  }

  @Patch(':billDetailId')
  update(
    @Param('billDetailId') billDetailId: string,
    @Body() updateRoleDto: Prisma.BillDetailUpdateInput,
  ) {
    return this.billDetailService.update(billDetailId, updateRoleDto);
  }

  @Delete(':billDetailId')
  remove(@Param('billDetailId') billDetailId: string) {
    return this.billDetailService.remove(billDetailId);
  }
}
