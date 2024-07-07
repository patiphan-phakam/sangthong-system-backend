import { Injectable } from '@nestjs/common';
import { ShelfProductRepo } from './ShelfProduct.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ShelfProductService {
  constructor(private productUnitRepo: ShelfProductRepo) {}
  create(createRoleDto: Prisma.ShelfProductCreateInput) {
    return this.productUnitRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.productUnitRepo.findAll();
  }

  findByShelfProductId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ShelfProductUpdateInput) {
    return this.productUnitRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productUnitRepo.delete({ where: { id } });
  }
}
