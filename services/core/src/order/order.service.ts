import { Injectable } from '@nestjs/common';
import { OrderRepo } from './order.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class OrderService {
  constructor(private orderRepo: OrderRepo) {}
  create(createRoleDto: Prisma.OrderCreateInput) {
    return this.orderRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.orderRepo.findAll({ include: { orderDetail: true } });
  }

  findByOrderId(orderId: string) {
    return this.orderRepo.findFrist({
      where: { orderId },
      include: { orderDetail: true },
    });
  }

  update(orderId: string, updateRoleDto: Prisma.OrderUpdateInput) {
    return this.orderRepo.update({
      where: { orderId },
      data: updateRoleDto,
    });
  }

  remove(orderId: string) {
    return this.orderRepo.delete({ where: { orderId } });
  }
}
