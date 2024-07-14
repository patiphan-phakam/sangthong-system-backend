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
import { BillPackDetailService } from './BillPackDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('bill-pack-detail')
export class BillPackDetailController {
  constructor(private readonly billPackDetailService: BillPackDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillPackDetailCreateInput) {
    return this.billPackDetailService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billPackDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':bcdId')
  findByBillPackDetailId(@Param('bcdId') bcdId: string) {
    return this.billPackDetailService.findByBillPackDetailId(bcdId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billPackDetailService.findByBillId(billId);
  }

  @Patch(':bcdId')
  update(
    @Param('bcdId') bcdId: string,
    @Body() updateRoleDto: Prisma.BillPackDetailUpdateInput,
  ) {
    return this.billPackDetailService.update(bcdId, updateRoleDto);
  }

  @Delete(':bcdId')
  remove(@Param('bcdId') bcdId: string) {
    return this.billPackDetailService.remove(bcdId);
  }
}
