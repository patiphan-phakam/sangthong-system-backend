import { Injectable } from '@nestjs/common';
import { TransportationLineCustomerRepo } from './TransportationLineCustomer.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationLineCustomerService {
  constructor(
    private transportationLineCustomerRepo: TransportationLineCustomerRepo,
  ) {}
  create(createRoleDto: Prisma.TransportationLineCustomerCreateInput) {
    return this.transportationLineCustomerRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationLineCustomerRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { tptlId: 'asc' },
    });
    const result = await this.transportationLineCustomerRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByTransportationLineCustomerId(id: number) {
    return this.transportationLineCustomerRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.transportationLineCustomerRepo.findFrist({ where: { id } });
  }

  update(
    id: number,
    updateRoleDto: Prisma.TransportationLineCustomerUpdateInput,
  ) {
    return this.transportationLineCustomerRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.transportationLineCustomerRepo.delete({ where: { id } });
  }
}
