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
import { BillSummaryDailyService } from './BillSummaryDaily.service';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';
import { checkNumberHelper } from 'src/utils/convert-helper';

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
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
    @Query('sorter') sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    return this.billSummaryDailyService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
      sorter,
    );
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
