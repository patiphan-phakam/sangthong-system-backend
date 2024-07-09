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
import { OrderDetailService } from './OrderDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('order-detail')
export class OrderDetailController {
  constructor(private readonly orderDetailService: OrderDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.OrderDetailCreateInput) {
    return this.orderDetailService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.orderDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }
  @Get(':orderDetailId')
  findByOrderDetailId(@Param('orderDetailId') orderDetailId: string) {
    return this.orderDetailService.findByOrderDetailId(orderDetailId);
  }

  @Patch(':orderDetailId')
  update(
    @Param('orderDetailId') orderDetailId: string,
    @Body() updateRoleDto: Prisma.OrderDetailUpdateInput,
  ) {
    return this.orderDetailService.update(orderDetailId, updateRoleDto);
  }

  @Delete(':orderDetailId')
  remove(@Param('orderDetailId') orderDetailId: string) {
    return this.orderDetailService.remove(orderDetailId);
  }
}
