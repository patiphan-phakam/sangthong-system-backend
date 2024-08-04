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
import { CustomersTypeService } from './customersType.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('customers-type')
export class CustomersTypeController {
  constructor(private readonly customersTypeService: CustomersTypeService) {}

  private logger = new Logger('CustomersType Controller');

  @Get('')
  async findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return await this.customersTypeService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':typeNo')
  async findByCustomersTypeId(@Param() params) {
    const typeNo = params.typeNo;
    const data = await this.customersTypeService.findByTypeNo(typeNo);
    if (!data) throw new NotFoundException('Not found customersType');
    return data;
  }

  @Post()
  async create(@Body() data) {
    await this.customersTypeService.create(data);
  }

  @Patch(':typeNo')
  async update(
    @Param('typeNo') typeNo: string,
    @Body() form: Prisma.CustomersTypeUpdateInput,
  ) {
    return await this.customersTypeService.update(typeNo, form);
  }
  @Delete(':typeNo')
  async delete(@Param() params) {
    const typeNo = params.typeNo;
    return await this.customersTypeService.delete(typeNo);
  }
}
