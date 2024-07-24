import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
} from '@nestjs/common';
import { BillDetailService } from './BillDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-detail')
@UseGuards(AuthGuard)
export class BillDetailController {
  constructor(private readonly billDetailService: BillDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillDetailCreateInput) {
    return this.billDetailService.create(createRoleDto);
  }

  @Post('validate_productnum/:billDetailId')
  validateProductNum(
    @Param('billDetailId') billDetailId: string,
    @Body('proNum') proNum: number,
  ) {
    return this.billDetailService.validateProductNum(billDetailId, proNum);
  }

  @Post('validate_productunit/:billDetailId')
  validateProductUnit(
    @Param('billDetailId') billDetailId: string,
    @Body('proUnit') proUnit: string,
  ) {
    return this.billDetailService.validateProductUnit(billDetailId, proUnit);
  }

  @Post('validate_duplicate/:billId')
  validateDuplicate(
    @Param('billId') billId: string,
    @Body('proNo') proNo: string,
  ) {
    return this.billDetailService.validateDuplicate(billId, proNo);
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

  @Get('findbysql/:billId')
  findBysql(
    @Param('billId') billId,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billDetailService.findBysql(
      billId,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('search/:billDetailId')
  searchBillDetail(@Param('billDetailId') billDetailId) {
    return this.billDetailService.findBySearch(billDetailId);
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
