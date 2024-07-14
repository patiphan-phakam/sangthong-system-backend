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
import { OrderService } from './order.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('order')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.OrderCreateInput) {
    return this.orderService.create(createRoleDto);
  }

  @Post('import')
  import(@Body() data: Prisma.OrderCreateManyInput) {
    return this.orderService.create(data);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.orderService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':orderId')
  findByOrderId(@Param('orderId') orderId: string) {
    return this.orderService.findByOrderId(orderId);
  }

  @Patch(':orderId')
  update(
    @Param('orderId') orderId: string,
    @Body() updateRoleDto: Prisma.OrderUpdateInput,
  ) {
    return this.orderService.update(orderId, updateRoleDto);
  }

  @Delete(':orderId')
  remove(@Param('orderId') orderId: string) {
    return this.orderService.remove(orderId);
  }
}
