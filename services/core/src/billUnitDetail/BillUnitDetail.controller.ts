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
} from '@nestjs/common';
import { BillUnitDetailService } from './BillUnitDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-unit-detail')
@UseGuards(AuthGuard)
export class BillUnitDetailController {
  constructor(private readonly billUnitDetailService: BillUnitDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillUnitDetailCreateInput) {
    return this.billUnitDetailService.create(createRoleDto);
  }
  @Get()
  findAll() {
    return this.billUnitDetailService.findAll();
  }
  @Patch(':budId')
  update(
    @Param('budId') budId: string,
    @Body() updateRoleDto: Prisma.BillUnitDetailUpdateInput,
  ) {
    return this.billUnitDetailService.update(budId, updateRoleDto);
  }

  @Delete(':budId')
  remove(@Param('budId') budId: string) {
    return this.billUnitDetailService.remove(budId);
  }
}
