import { Controller, Get, UseGuards, Query } from '@nestjs/common';
import { BillSummaryService } from './BillSummary.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('bill-summary')
@UseGuards(AuthGuard)
export class BillSummaryController {
  constructor(private readonly billSummaryService: BillSummaryService) {}

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
    @Query('sorter') sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    return this.billSummaryService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
      sorter,
    );
  }
}
