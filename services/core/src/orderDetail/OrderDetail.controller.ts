import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { OrderDetailService } from './OrderDetail.service';
import { Prisma } from '@prisma/client';

@Controller('order-detail')
export class OrderDetailController {
  constructor(private readonly orderDetailService: OrderDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.OrderDetailCreateInput) {
    return this.orderDetailService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.orderDetailService.findAll();
  }

  @Get(':orderDetailId')
  findByOrderDetailId(@Param('orderDetailId') orderDetailId: string) {
    return this.orderDetailService.findByOrderDetailId(orderDetailId);
  }

  @Get('/car/:orderDetailId')
  findByCarId(@Param('orderDetailId') orderDetailId: string) {
    return this.orderDetailService.findByCarId(orderDetailId);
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
