import { Injectable } from '@nestjs/common';
import { ProductBarcodeRepo } from './ProductBarcode.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductBarcodeService {
  constructor(private carImageRepo: ProductBarcodeRepo) {}
  create(createRoleDto: Prisma.ProductBarcodeCreateInput) {
    return this.carImageRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.carImageRepo.findAll();
  }

  findByProductBarcodeId(id: number) {
    return this.carImageRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.carImageRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ProductBarcodeUpdateInput) {
    return this.carImageRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.carImageRepo.delete({ where: { id } });
  }
}
