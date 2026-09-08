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
import { BillSummaryService } from './billSummary.service';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-summary-dashboard')
@UseGuards(AuthGuard)
export class BillSummaryController {
  constructor(private readonly billSummaryService: BillSummaryService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillSummaryCreateInput) {
    return this.billSummaryService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('startDate') startDate?: Date,
    @Query('endDate') endDate?: Date,
  ) {
    return this.billSummaryService.findWithDate(startDate, endDate);
  }

  @Get(':bsId')
  findOne(
    @Param('bsId')
    bsId: string,
  ) {
    return this.billSummaryService.findById(bsId);
  }

  @Patch(':bsId')
  update(
    @Param('bsId')
    bsId: string,
    @Body() updateRoleDto: Prisma.BillSummaryUpdateInput,
  ) {
    return this.billSummaryService.update(bsId, updateRoleDto);
  }

  @Delete(':bsId')
  delete(
    @Param('bsId')
    bsId: string,
  ) {
    return this.billSummaryService.delete(bsId);
  }
}
