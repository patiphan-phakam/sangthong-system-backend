import { Injectable } from '@nestjs/common';
import { OrderDetailRepo } from './OrderDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class OrderDetailService {
  constructor(private orderDetailRepo: OrderDetailRepo) {}
  create(createRoleDto: Prisma.OrderDetailCreateInput) {
    return this.orderDetailRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.orderDetailRepo.findAll();
  }

  findByOrderDetailId(orderDetailId: string) {
    return this.orderDetailRepo.findFrist({ where: { orderDetailId } });
  }

  findByCarId(orderDetailId: string) {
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
