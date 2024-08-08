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
import { BillPackService } from './BillPack.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-pack')
@UseGuards(AuthGuard)
export class BillPackController {
  constructor(private readonly billPackService: BillPackService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillPackCreateManyInput, @Req() req: any) {
    const userId = req.user.userId;
    return this.billPackService.create(userId, createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billPackService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':billPackId')
  findByBillPackId(@Param('billPackId') billPackId: string) {
    return this.billPackService.findByBillPackId(billPackId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billPackService.findByBillId(billId);
  }

  @Patch(':billPackId')
  update(
    @Param('billPackId') billPackId: string,
    @Body() updateRoleDto: Prisma.BillPackUpdateInput,
  ) {
    return this.billPackService.update(billPackId, updateRoleDto);
  }

  @Delete(':billPackId')
  remove(@Param('billPackId') billPackId: string) {
    return this.billPackService.remove(billPackId);
  }
}
