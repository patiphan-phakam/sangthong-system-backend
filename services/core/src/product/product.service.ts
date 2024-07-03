import { Injectable } from '@nestjs/common';
import { ProductRepo } from './product.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductService {
  constructor(private carImageRepo: ProductRepo) {}
  create(createRoleDto: Prisma.ProductCreateInput) {
    return this.carImageRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.carImageRepo.findAll();
  }

  findByProductId(id: number) {
    return this.carImageRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.carImageRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ProductUpdateInput) {
    return this.carImageRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.carImageRepo.delete({ where: { id } });
  }
}
