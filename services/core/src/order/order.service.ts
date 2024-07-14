import { Injectable } from '@nestjs/common';
import { OrderRepo } from './order.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class OrderService {
  constructor(private orderRepo: OrderRepo) {}
  create(createRoleDto: Prisma.OrderCreateInput) {
    return this.orderRepo.create({ data: createRoleDto });
  }

  import(data: Prisma.OrderCreateManyInput) {
    return this.orderRepo.createMany({ data });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.orderRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.orderRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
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
