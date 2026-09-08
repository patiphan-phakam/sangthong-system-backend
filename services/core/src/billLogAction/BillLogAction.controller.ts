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
import { BillLogActionService } from './BillLogAction.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('bill-log-action')
@UseGuards(AuthGuard)
export class BillLogActionController {
  constructor(private readonly billLogService: BillLogActionService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.BillLogActionCreateManyInput,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    return this.billLogService.create(createRoleDto, userId);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billLogService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':blaId')
  findByBillLogActionId(@Param('blaId') blaId: string) {
    return this.billLogService.findByBillLogActionId(blaId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billLogService.findByBillId(billId);
  }

  @Patch(':blaId')
  update(
    @Param('blaId') blaId: string,
    @Body() updateRoleDto: Prisma.BillLogActionUpdateInput,
  ) {
    return this.billLogService.update(blaId, updateRoleDto);
  }

  @Delete(':blaId')
  remove(@Param('blaId') blaId: string) {
    return this.billLogService.remove(blaId);
  }
}
