import { Injectable } from '@nestjs/common';
import { TransportationLineRepo } from './TransportationLine.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationLineService {
  constructor(private productUnitRepo: TransportationLineRepo) {}
  create(createRoleDto: Prisma.TransportationLineCreateInput) {
    return this.productUnitRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.productUnitRepo.findAll();
  }

  findByTransportationLineId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.TransportationLineUpdateInput) {
    return this.productUnitRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productUnitRepo.delete({ where: { id } });
  }
}
