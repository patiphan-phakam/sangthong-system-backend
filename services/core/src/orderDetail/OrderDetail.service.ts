import { Injectable } from '@nestjs/common';
import { OrderDetailRepo } from './OrderDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class OrderDetailService {
  constructor(private orderDetailRepo: OrderDetailRepo) {}
  create(createRoleDto: Prisma.OrderDetailCreateInput) {
    return this.orderDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.orderDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: [{ proNum: 'asc' }],
    });
    const result = await this.orderDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByOrderDetailId(orderDetailId: string) {
    return this.orderDetailRepo.findFrist({ where: { orderDetailId } });
  }

  update(orderDetailId: string, updateRoleDto: Prisma.OrderDetailUpdateInput) {
    return this.orderDetailRepo.update({
      where: { orderDetailId },
      data: updateRoleDto,
    });
  }

  remove(orderDetailId: string) {
    return this.orderDetailRepo.delete({ where: { orderDetailId } });
  }
}
