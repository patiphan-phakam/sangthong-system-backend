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
import { BillCheckDetailService } from './BillCheckDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('bill-check-detail')
export class BillCheckDetailController {
  constructor(
    private readonly billCheckDetailService: BillCheckDetailService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillCheckDetailCreateInput) {
    return this.billCheckDetailService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billCheckDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':bcdId')
  findByBillCheckDetailId(@Param('bcdId') bcdId: string) {
    return this.billCheckDetailService.findByBillCheckDetailId(bcdId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billCheckDetailService.findByBillId(billId);
  }

  @Patch(':bcdId')
  update(
    @Param('bcdId') bcdId: string,
    @Body() updateRoleDto: Prisma.BillCheckDetailUpdateInput,
  ) {
    return this.billCheckDetailService.update(bcdId, updateRoleDto);
  }

  @Delete(':bcdId')
  remove(@Param('bcdId') bcdId: string) {
    return this.billCheckDetailService.remove(bcdId);
  }
}
