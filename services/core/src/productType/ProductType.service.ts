import { Injectable } from '@nestjs/common';
import { ProductTypeRepo } from './ProductType.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductTypeService {
  constructor(private productTypeRepo: ProductTypeRepo) {}
  create(createRoleDto: Prisma.ProductTypeCreateInput) {
    return this.productTypeRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.productTypeRepo.findAll();
  }

  findByProductTypeId(id: number) {
    return this.productTypeRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.productTypeRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ProductTypeUpdateInput) {
    return this.productTypeRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productTypeRepo.delete({ where: { id } });
  }
}
