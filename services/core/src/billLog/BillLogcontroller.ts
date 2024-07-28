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
  Req,
} from '@nestjs/common';
import { BillLogService } from './BillLog.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-log')
@UseGuards(AuthGuard)
export class BillLogController {
  constructor(private readonly billLogService: BillLogService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.BillLogCreateManyInput,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    const username = req.user.username;
    return this.billLogService.create(createRoleDto, userId, username);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billLogService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':billLogId')
  findByBillLogId(@Param('billLogId') billLogId: string) {
    return this.billLogService.findByBillLogId(billLogId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billLogService.findByBillId(billId);
  }

  @Patch(':billLogId')
  update(
    @Param('billLogId') billLogId: string,
    @Body() updateRoleDto: Prisma.BillLogUpdateInput,
  ) {
    return this.billLogService.update(billLogId, updateRoleDto);
  }

  @Delete(':billLogId')
  remove(@Param('billLogId') billLogId: string) {
    return this.billLogService.remove(billLogId);
  }
}
