import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { BillWithdrawService } from './BillWithdraw.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-withdraw')
@UseGuards(AuthGuard)
export class BillWithdrawController {
  constructor(private readonly billWithdrawService: BillWithdrawService) {}

  @Post('validate_endbill/:billId')
  validateEndBillWithDraw(@Param('billId') billId: string) {
    return this.billWithdrawService.validateEndBillWithDraw(billId);
  }

  @Post()
  create(
    @Body() createRoleDto: Prisma.BillWithdrawCreateManyInput,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    return this.billWithdrawService.create(userId, createRoleDto);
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

  @Get(':billWithdrawId')
  findByBillWithdrawId(@Param('billWithdrawId') billWithdrawId: string) {
    return this.billWithdrawService.findByBillWithdrawId(billWithdrawId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billWithdrawService.findByBillId(billId);
  }

  @Patch(':billId')
  update(
    @Param('billId') billId: string,
    @Body() updateRoleDto: Prisma.BillWithdrawUpdateInput,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    return this.billWithdrawService.update(userId, billId, updateRoleDto);
  }

  @Delete(':billId')
  remove(@Param('billId') billId: string) {
    return this.billWithdrawService.remove(billId);
  }
}
