import { Injectable } from '@nestjs/common';
import { ProductBarcodeRepo } from './ProductBarcode.repo';
import { Prisma } from '@prisma/client';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { BillCheckDetailRepo } from 'src/billCheckDetail/BillCheckDetail.repo';

@Injectable()
export class ProductBarcodeService {
  constructor(
    private ProductBarcodeRepo: ProductBarcodeRepo,
    private productUnitRepo: ProductUnitRepo,
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private billCheckDetailRepo: BillCheckDetailRepo,
  ) {}
  create(createRoleDto: Prisma.ProductBarcodeCreateInput) {
    return this.ProductBarcodeRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.ProductBarcodeRepo.findAll();
  }

  async searchProductBarCodeBill(billId: string, barcode: string) {
    const resUnitProduct = await this.ProductBarcodeRepo.findFrist({
      where: { barcode },
    });
    if (resUnitProduct && resUnitProduct.unitId && resUnitProduct.proId) {
      const resUnitName = await this.productUnitRepo.findFrist({
        where: { unitId: resUnitProduct.unitId },
      });
      if (resUnitName && resUnitName.unitName) {
        return this.billWithdrawDetailRepo.updateMany({
          where: {
            billId,
            proId: resUnitProduct.proId,
            proUnit: { contains: resUnitName.unitName },
          },
          data: { status: 'COMPLETE' },
        });
      }
    }
  }
  async searchProductBarCodebillCheck(billId: string, barcode: string) {
    const resUnitProduct = await this.ProductBarcodeRepo.findFrist({
      where: { barcode },
    });
    if (resUnitProduct && resUnitProduct.unitId && resUnitProduct.proId) {
      const resUnitName = await this.productUnitRepo.findFrist({
        where: { unitId: resUnitProduct.unitId },
      });
      if (resUnitName && resUnitName.unitName) {
        return this.billCheckDetailRepo.updateMany({
          where: {
            billId,
            proId: resUnitProduct.proId,
            proUnit: { contains: resUnitName.unitName },
          },
          data: { status: 'COMPLETE' },
        });
      }
    }
  }

  findByBarCodeId(id: number) {
    return this.ProductBarcodeRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ProductBarcodeUpdateInput) {
    return this.ProductBarcodeRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.ProductBarcodeRepo.delete({ where: { id } });
  }
}
