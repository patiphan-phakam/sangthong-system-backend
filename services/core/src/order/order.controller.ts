import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { Prisma } from '@prisma/client';

@Controller('order')
export class OrderController {
  constructor(private readonly transportationLineService: OrderService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.OrderCreateInput) {
    return this.transportationLineService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.transportationLineService.findAll();
  }

  @Get(':orderId')
  findByOrderId(@Param('orderId') orderId: string) {
    return this.transportationLineService.findByOrderId(orderId);
  }

  @Patch(':orderId')
  update(
    @Param('orderId') orderId: string,
    @Body() updateRoleDto: Prisma.OrderUpdateInput,
  ) {
    return this.transportationLineService.update(orderId, updateRoleDto);
  }

  @Delete(':orderId')
  remove(@Param('orderId') orderId: string) {
    return this.transportationLineService.remove(orderId);
  }
}
