import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import { BillService } from './Bill.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { FilterBillDto } from './dto/filter-bill.dto';

@Controller('bill')
export class BillController {
  constructor(private readonly billService: BillService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillCreateInput) {
    return this.billService.create(createRoleDto);
  }

  @Post('/import')
  import(@Body() data: Prisma.BillCreateManyInput) {
    return this.billService.import(data);
  }

  @Post('/vender')
  vender(@Query() query: any) {
    console.log('🚀 ~ BillController ~ vender ~ data:', query);
    return query;
    // return this.billService.import(data);
  }

  @Get()
  findAll(
    @Query('query') query: FilterBillDto,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billService.findByBillId(billId);
  }

  @Patch(':billId')
  update(
    @Param('billId') billId: string,
    @Body() updateRoleDto: Prisma.BillUpdateInput,
  ) {
    return this.billService.update(billId, updateRoleDto);
  }

  @Delete(':billId')
  remove(@Param('billId') billId: string) {
    return this.billService.remove(billId);
  }
}
