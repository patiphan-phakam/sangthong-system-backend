import { Injectable } from '@nestjs/common';
import { ProductPriceRepo } from './ProductPrice.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductPriceService {
  constructor(private productPriceRepo: ProductPriceRepo) {}
  create(createRoleDto: Prisma.ProductPriceCreateInput) {
    return this.productPriceRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.productPriceRepo.findAll();
  }

  findByProductPriceId(id: number) {
    return this.productPriceRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.productPriceRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ProductPriceUpdateInput) {
    return this.productPriceRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productPriceRepo.delete({ where: { id } });
  }
}
