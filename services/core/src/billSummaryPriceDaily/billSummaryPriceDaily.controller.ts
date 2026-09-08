import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Query,
} from '@nestjs/common';
import { BillSummaryPriceDailyService } from './billSummaryPriceDaily.service';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-summary-price-daily')
@UseGuards(AuthGuard)
export class BillSummaryPriceDailyController {
  constructor(
    private readonly billSummaryPriceDailyService: BillSummaryPriceDailyService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillSummaryPriceDailyCreateInput) {
    return this.billSummaryPriceDailyService.create(createRoleDto);
  }

  @Get()
  findWithDate(
    @Query('startDate') startDate?: Date,
    @Query('endDate') endDate?: Date,
  ) {
    return this.billSummaryPriceDailyService.findWithDate(startDate, endDate);
  }

  @Get(':bspdId')
  findOne(
    @Param('bspdId')
    bspdId: string,
  ) {
    return this.billSummaryPriceDailyService.findById(bspdId);
  }

  @Patch(':bspdId')
  update(
    @Param('bspdId')
    bspdId: string,
    @Body() updateRoleDto: Prisma.BillSummaryPriceDailyUpdateInput,
  ) {
    return this.billSummaryPriceDailyService.update(bspdId, updateRoleDto);
  }

  @Delete(':bspdId')
  delete(
    @Param('bspdId')
    bspdId: string,
  ) {
    return this.billSummaryPriceDailyService.delete(bspdId);
  }
}
