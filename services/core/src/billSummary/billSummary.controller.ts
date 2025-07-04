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
import { BillSummaryService } from './billSummary.service';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-summary')
@UseGuards(AuthGuard)
export class BillSummaryController {
  constructor(private readonly billSummaryService: BillSummaryService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillSummaryCreateInput) {
    return this.billSummaryService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.billSummaryService.findAll();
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
