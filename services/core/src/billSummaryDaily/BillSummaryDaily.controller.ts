import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { BillSummaryDailyService } from './BillSummaryDaily.service';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-summary-daily')
@UseGuards(AuthGuard)
export class BillSummaryDailyController {
  constructor(
    private readonly billSummaryDailyService: BillSummaryDailyService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillSummaryDailyCreateInput) {
    return this.billSummaryDailyService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.billSummaryDailyService.findAll();
  }

  @Patch(':bsdId')
  update(
    @Param('bsdId') bsdId: string,
    @Body() updateRoleDto: Prisma.BillSummaryDailyUpdateInput,
  ) {
    return this.billSummaryDailyService.update(bsdId, updateRoleDto);
  }

  @Delete(':bsdId')
  remove(@Param('bsdId') bsdId: string) {
    return this.billSummaryDailyService.remove(bsdId);
  }
}
