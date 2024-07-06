import { Injectable } from '@nestjs/common';
import { TransportationLineCustomerRepo } from './TransportationLineCustomer.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationLineCustomerService {
  constructor(private productUnitRepo: TransportationLineCustomerRepo) {}
  create(createRoleDto: Prisma.TransportationLineCustomerCreateInput) {
    return this.productUnitRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.productUnitRepo.findAll();
  }

  findByTransportationLineCustomerId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  update(
    id: number,
    updateRoleDto: Prisma.TransportationLineCustomerUpdateInput,
  ) {
    return this.productUnitRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productUnitRepo.delete({ where: { id } });
  }
}
