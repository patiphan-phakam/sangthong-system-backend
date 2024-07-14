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
  constructor(private readonly billService: BillDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillDetailCreateInput) {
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
  findByBillDetailId(@Param('billId') billId: string) {
    return this.billService.findByBillDetailId(billId);
  }

  @Patch(':billId')
  update(
    @Param('billId') billId: string,
    @Body() updateRoleDto: Prisma.BillDetailUpdateInput,
  ) {
    return this.billService.update(billId, updateRoleDto);
  }

  @Delete(':billId')
  remove(@Param('billId') billId: string) {
    return this.billService.remove(billId);
  }
}
