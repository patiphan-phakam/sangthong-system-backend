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

  @Post('validate_endbill/:billId')
  validateEndBillWithDraw(@Param('billId') billId: string) {
    return this.billWithdrawDetailService.validateEndBillWithDraw(billId);
  }

  @Post('validate_productnum/:bwddId')
  validateProductNum(
    @Param('bwddId') bwddId: string,
    @Body('proNum') proNum: number,
  ) {
    return this.billWithdrawDetailService.validateProductNum(bwddId, proNum);
  }

  @Post('validate_productunit/:bwddId')
  validateProductUnit(
    @Param('bwddId') bwddId: string,
    @Body('proId') proId: string,
    @Body('proUnitId') proUnitId: string,
  ) {
    return this.billWithdrawDetailService.validateProductUnit(
      bwddId,
      proId,
      proUnitId,
    );
  }

  @Post('validate_duplicate/:bwddId')
  validateDuplicate(@Param('bwddId') bwddId: string) {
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

  @Get('mobile')
  mobile(@Query('query') query) {
    return this.billWithdrawDetailService.findByQuery(query);
  }

  @Get(':bwddId')
  findByBillWithdrawDetailId(@Param('bwddId') bwddId: string) {
    return this.billWithdrawDetailService.findByBillWithdrawDetailId(bwddId);
  }
  @Get('find-by-billid-proid/:billId/:proId/:proUuid')
  findBybillIdAndProId(
    @Param('billId') billId: string,
    @Param('proId') proId: string,
    @Param('proUuid') proUuid: string,
  ) {
    return this.billWithdrawDetailService.findByBillIdAndProId(
      billId,
      proId,
      proUuid,
    );
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billWithdrawDetailService.findByBillId(billId);
  }

  @Patch('reset/:billId')
  reset(@Param('billId') billId: string) {
    return this.billWithdrawDetailService.reset(billId);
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
