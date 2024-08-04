import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CustomersPriceService } from './customersPrice.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('customers-price')
export class CustomersPriceController {
  constructor(private readonly customersPriceService: CustomersPriceService) {}

  private logger = new Logger('CustomersPrice Controller');

  @Get('')
  async findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return await this.customersPriceService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':priceNo')
  async findByCustomersPriceId(@Param() params) {
    const priceNo = params.priceNo;
    const data = await this.customersPriceService.findByPriceNo(priceNo);
    if (!data) throw new NotFoundException('Not found customersPrice');
    return data;
  }

  @Post()
  async create(@Body() data) {
    await this.customersPriceService.create(data);
  }

  @Patch(':priceNo')
  async update(
    @Param('priceNo') priceNo: string,
    @Body() form: Prisma.CustomersPriceUpdateInput,
  ) {
    return await this.customersPriceService.update(priceNo, form);
  }
  @Delete(':priceNo')
  async delete(@Param() params) {
    const priceNo = params.priceNo;
    return await this.customersPriceService.delete(priceNo);
  }
}
