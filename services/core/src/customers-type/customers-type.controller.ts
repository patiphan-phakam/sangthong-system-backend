import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { CustomersTypeService } from './customers-type.service';
import { CreateCustomersTypeDto } from './dto/create-customers-type.dto';
import { UpdateCustomersTypeDto } from './dto/update-customers-type.dto';

@Controller('customers-type')
export class CustomersTypeController {
  constructor(private readonly customersTypeService: CustomersTypeService) {}

  @Post()
  create(@Body() createCustomersTypeDto: CreateCustomersTypeDto) {
    return this.customersTypeService.create(createCustomersTypeDto);
  }

  @Get()
  findAll() {
    return this.customersTypeService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.customersTypeService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateCustomersTypeDto: UpdateCustomersTypeDto) {
    return this.customersTypeService.update(+id, updateCustomersTypeDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.customersTypeService.remove(+id);
  }
}
