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
import { CustomerService } from './customer.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('customer')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  private logger = new Logger('Customer Controller');

  @Get('')
  async findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
    @Query('sorter') sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    return await this.customerService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
      sorter,
    );
  }
  @Get('find-list')
  async findList() {
    return await this.customerService.findList();
  }
  @Get(':customerId')
  async findByCustomerId(@Param() params) {
    const customerId = params.customerId;
    const data = await this.customerService.findByCustomerId(customerId);
    if (!data) throw new NotFoundException('Not found customer');
    return data;
  }
  @Get('/detail/:customerId')
  async findDetailByCustomerId(@Param() params) {
    const customerId = params.customerId;
    return await this.customerService.findDetailByCustomerId(customerId);
  }

  @Post()
  async create(@Body() data) {
    return await this.customerService.create(data);
  }

  @Post('/vender')
  async vender(@Query() query) {
    return await this.customerService.vender(query);
  }

  @Patch(':customerId')
  async update(
    @Param('customerId') customerId: string,
    @Body() form: Prisma.CustomerUpdateInput,
  ) {
    return await this.customerService.update(customerId, form);
  }
  @Delete(':customerId')
  async delete(@Param() params) {
    const customerId = params.customerId;
    return await this.customerService.delete(customerId);
  }
}
