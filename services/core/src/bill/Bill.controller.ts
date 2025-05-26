import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  NotFoundException,
  Req,
} from '@nestjs/common';
import { BillService } from './Bill.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { FilterBillDto } from './dto/filter-bill.dto';
import {
  CreateBillByVenderDto,
  CreateBillByVenderMapperDto,
} from './dto/vender-bill.dto';

@Controller('bill')
export class BillController {
  constructor(private readonly billService: BillService) {}

  @Post()
  create(@Body() data: any) {
    return this.billService.create(data);
  }

  @Post('/import')
  import(@Body() data: Prisma.BillCreateManyInput) {
    return this.billService.import(data);
  }

  @Post('/vender')
  vender(@Query() query: CreateBillByVenderMapperDto, @Req() req: any) {
    const { billId } = query;
    if (!billId) throw new NotFoundException('billId is required');
    const originalUrl = req.originalUrl;
    const decodedUrl = decodeURIComponent(originalUrl);
    const url = `${req.get('Host')}${decodedUrl}`;
    return this.billService.vender(query, url);
  }

  @Post('/vender/delete')
  venderDelete(@Query() query: CreateBillByVenderMapperDto, @Req() req: any) {
    const { billId } = query;
    if (!billId) throw new NotFoundException('billId is required');
    const originalUrl = req.originalUrl;
    const decodedUrl = decodeURIComponent(originalUrl);
    const url = `${req.get('Host')}${decodedUrl}`;
    return this.billService.removeBill(billId, url);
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
  @Get('mobile')
  findBillMobileAll(@Query('query') query: FilterBillDto) {
    return this.billService.findBillMobileAll(query);
  }
  @Get('/bill-by-transportation-line/:tptlId')
  findByTransportationLine(@Param('tptlId') tptlId: string) {
    return this.billService.findByTransportationLine(tptlId);
  }
  @Get('/bill-by-frame-id/:frameid')
  findByFrameId(
    @Param('frameid') frameid: string,
    @Query('take') take: string,
    @Query('skip') skip: string,
  ) {
    return this.billService.findByFrameId(frameid, +take, +skip);
  }

  @Get(':billId')
  findByBillId(@Param('billId') billId: string) {
    return this.billService.findByBillId(billId);
  }

  @Patch()
  updateMany(@Body() updateRoleDto: Prisma.BillUpdateManyArgs[]) {
    return this.billService.updateMany(updateRoleDto);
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
