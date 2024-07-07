import { Injectable } from '@nestjs/common';
import { ProductUnitRepo } from './ProductUnit.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductUnitService {
  constructor(private productUnitRepo: ProductUnitRepo) {}
  create(createRoleDto: Prisma.ProductUnitCreateInput) {
    return this.productUnitRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.productUnitRepo.findAll();
  }

  findByProductUnitId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ProductUnitUpdateInput) {
    return this.productUnitRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productUnitRepo.delete({ where: { id } });
  }
}
