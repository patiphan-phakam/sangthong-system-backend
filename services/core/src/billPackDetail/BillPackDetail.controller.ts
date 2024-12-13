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

  @Post('validate_endbill/:billId')
  validateEndBillPack(@Param('billId') billId: string) {
    return this.billPackDetailService.validateEndBillPack(billId);
  }

  @Post('validate_productnum/:bcdId')
  validateProductNum(
    @Param('bcdId') bcdId: string,
    @Body('proNum') proNum: number,
  ) {
    return this.billPackDetailService.validateProductNum(bcdId, proNum);
  }

  @Post('validate_productunit/:bcdId')
  validateProductUnit(
    @Param('bcdId') bcdId: string,
    @Body('proId') proId: string,
    @Body('proUnitId') proUnitId: string,
  ) {
    return this.billPackDetailService.validateProductUnit(
      bcdId,
      proId,
      proUnitId,
    );
  }

  @Post('validate_duplicate/:bcdId')
  validateDuplicate(@Param('bcdId') bcdId: string) {
    return this.billPackDetailService.validateDuplicate(bcdId);
  }

  @Post(':billId')
  startBill(@Param('billId') billId: string) {
    return this.billPackDetailService.startBill(billId);
  }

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
  @Get('nopage')
  findAllNopage(@Query('query') query) {
    return this.billPackDetailService.findAllNopage(query);
  }

  @Get(':bcdId')
  findByBillPackDetailId(@Param('bcdId') bcdId: string) {
    return this.billPackDetailService.findByBillPackDetailId(bcdId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billPackDetailService.findByBillId(billId);
  }

  @Patch('save/:billId')
  save(@Param('billId') billId: string) {
    return this.billPackDetailService.save(billId);
  }

  @Patch('reset/:billId')
  reset(@Param('billId') billId: string) {
    return this.billPackDetailService.reset(billId);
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
