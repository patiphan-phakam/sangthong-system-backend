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

  @Post('validate_endbill/:billId')
  validateEndBillCheck(@Param('billId') billId: string) {
    return this.billCheckDetailService.validateEndBillCheck(billId);
  }

  @Post('validate_productnum/:bcdId')
  validateProductNum(
    @Param('bcdId') bcdId: string,
    @Body('proNum') proNum: number,
  ) {
    return this.billCheckDetailService.validateProductNum(bcdId, proNum);
  }

  @Post('validate_productunit/:bcdId')
  validateProductUnit(
    @Param('bcdId') bcdId: string,
    @Body('proId') proId: string,
    @Body('proUnitId') proUnitId: string,
  ) {
    return this.billCheckDetailService.validateProductUnit(
      bcdId,
      proId,
      proUnitId,
    );
  }

  @Post('validate_duplicate/:bcdId')
  validateDuplicate(@Param('bcdId') bcdId: string) {
    return this.billCheckDetailService.validateDuplicate(bcdId);
  }

  @Post(':billId')
  startBill(@Param('billId') billId: string) {
    return this.billCheckDetailService.startBill(billId);
  }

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
  @Get('mobile')
  mobile(@Query('query') query) {
    return this.billCheckDetailService.findByQuery(query);
  }
  @Get('mobile-scanner')
  findBillScanner(@Query('query') query) {
    return this.billCheckDetailService.findBillScanner(query);
  }
  @Get(':bcdId')
  findByBillCheckDetailId(@Param('bcdId') bcdId: string) {
    return this.billCheckDetailService.findByBillCheckDetailId(bcdId);
  }
  @Get('find-by-billid-proid/:billId/:proId/:proUuid')
  findBybillIdAndProId(
    @Param('billId') billId: string,
    @Param('proId') proId: string,
    @Param('proUuid') proUuid: string,
  ) {
    return this.billCheckDetailService.findByBillIdAndProId(
      billId,
      proId,
      proUuid,
    );
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billCheckDetailService.findByBillId(billId);
  }

  @Patch('update-bill-check/:billId/:bcdId')
  updateBillCheck(
    @Param('billId') billId: string,
    @Param('bcdId') bcdId: string,
    @Param('bwddId') bwddId: string,
    @Body('body')
    Body: {
      id: number;
      bcdId?: string;
      billId: string;
      orderNum: string;
      proId: string;
      proImage: string;
      proNo?: string | null;
      proName?: string | null;
      proNum?: number;
      proUnit?: string | null;
      proPrice?: string | null;
      proPriceTotal?: string | null;
      status?: string | null;
      createdAt?: Date | string | null;
      updatedAt?: Date | string | null;
      shelfId?: string;
      stock?: number;
      countStock?: number;
      totalPrice: number;
      proUuid: string;
    },
  ) {
    return this.billCheckDetailService.updateBillCheck(billId, bcdId, Body);
  }

  @Patch('reset/:billId')
  reset(@Param('billId') billId: string) {
    return this.billCheckDetailService.reset(billId);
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
