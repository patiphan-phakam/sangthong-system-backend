import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { CustomersPriceService } from './customers-price.service';
import { CreateCustomersPriceDto } from './dto/create-customers-price.dto';
import { UpdateCustomersPriceDto } from './dto/update-customers-price.dto';

@Controller('customers-price')
export class CustomersPriceController {
  constructor(private readonly customersPriceService: CustomersPriceService) {}

  @Post()
  create(@Body() createCustomersPriceDto: CreateCustomersPriceDto) {
    return this.customersPriceService.create(createCustomersPriceDto);
  }

  @Get()
  findAll() {
    return this.customersPriceService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.customersPriceService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateCustomersPriceDto: UpdateCustomersPriceDto) {
    return this.customersPriceService.update(+id, updateCustomersPriceDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.customersPriceService.remove(+id);
  }
}
