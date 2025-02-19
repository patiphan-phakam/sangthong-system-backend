import { Injectable, Logger } from '@nestjs/common';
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
      include: { customer: true },
      orderBy: { level: 'asc' },
    });
    const result = await this.transportationLineCustomerRepo.count({
      where: { ...query },
    });
    const total = result;
    return {
      data,
      total,
    };
  }

  findByTransportationLineCustomerId(tptlId: string) {
    return this.transportationLineCustomerRepo.findFrist({
      where: { tptlId },
    });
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
  async setTranspotLine(
    tptlId: string,
    createDto: Prisma.TransportationLineCustomerCreateManyInput,
  ) {
    await this.transportationLineCustomerRepo.deleteMany({
      where: { tptlId: tptlId },
    });
    return await this.transportationLineCustomerRepo.createMany({
      data: createDto,
    });
  }
  remove(id: number) {
    return this.transportationLineCustomerRepo.delete({ where: { id } });
  }
}
