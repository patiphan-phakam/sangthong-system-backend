import { Controller, Get, Param, Query } from '@nestjs/common';
import { ReportBillService } from './reportBill.service';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('report-bill')
export class ReportBillController {
  constructor(private readonly reportBillService: ReportBillService) {}

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
    @Query('sorter') sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    return this.reportBillService.findReportBill(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
      sorter,
    );
  }

  @Get(':billId')
  findWithBillId(@Param('billId') billId: string) {
    return this.reportBillService.findReportBillDetailWithBillId(billId);
  }

  @Get('vender/:billId')
  findApiWithBillId(@Param('billId') billId: string) {
    return this.reportBillService.findReportBillVenderWithBillId(billId);
  }

  @Get('image/:billId')
  findImages(@Param('billId') billId: string) {
    return this.reportBillService.findImageWithBillId(billId);
  }
}
