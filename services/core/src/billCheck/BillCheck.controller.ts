import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Req,
  UseGuards,
  Logger,
} from '@nestjs/common';
import { BillCheckService } from './BillCheck.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-check')
@UseGuards(AuthGuard)
export class BillCheckController {
  constructor(private readonly billCheckService: BillCheckService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.BillCheckCreateManyInput,
    @Req() req: any,
  ) {
    Logger.debug(createRoleDto);
    const userId = createRoleDto.userId ? createRoleDto.userId : '';
    return this.billCheckService.create(userId, createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billCheckService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':billCheckId')
  findByBillCheckId(@Param('billCheckId') billCheckId: string) {
    return this.billCheckService.findByBillCheckId(billCheckId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billCheckService.findByBillId(billId);
  }

  @Patch(':billId')
  update(
    @Param('billId') billId: string,
    @Req() req: any,
    @Body() updateRoleDto: Prisma.BillCheckUpdateInput,
  ) {
    const userId = req.user.userId;
    return this.billCheckService.update(billId, { ...updateRoleDto, userId });
  }

  @Delete(':billCheckId')
  remove(@Param('billCheckId') billCheckId: string) {
    return this.billCheckService.remove(billCheckId);
  }
}
