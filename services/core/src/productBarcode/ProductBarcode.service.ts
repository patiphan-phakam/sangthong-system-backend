import { Injectable } from '@nestjs/common';
import { ProductBarcodeRepo } from './ProductBarcode.repo';
import { Prisma } from '@prisma/client';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { BillCheckDetailRepo } from 'src/billCheckDetail/BillCheckDetail.repo';

@Injectable()
export class ProductBarcodeService {
  constructor(
    private productBarcodeRepo: ProductBarcodeRepo,
    private productUnitRepo: ProductUnitRepo,
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private billCheckDetailRepo: BillCheckDetailRepo,
  ) {}
  create(createRoleDto: Prisma.ProductBarcodeCreateInput) {
    return this.productBarcodeRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.productBarcodeRepo.findAll();
  }

  async searchProductBarCodeBill(billId: string, barcode: string) {
    const resUnitProduct = await this.productBarcodeRepo.findFrist({
      where: { barcode: barcode.replace(/ /g, '') },
    });
    if (resUnitProduct && resUnitProduct.unitName && resUnitProduct.proId) {
      return this.billWithdrawDetailRepo.updateMany({
        where: {
          billId,
          proId: resUnitProduct.proId,
          proUnit: { contains: resUnitProduct.unitName },
        },
        data: { status: 'COMPLETE' },
      });
    }
  }
  async searchProductBarCodebillCheck(billId: string, barcode: string) {
    const resUnitProduct = await this.productBarcodeRepo.findFrist({
      where: { barcode: barcode.replace(/ /g, '') },
    });
    if (resUnitProduct && resUnitProduct.unitName && resUnitProduct.proId) {
      return this.billCheckDetailRepo.updateMany({
        where: {
          billId,
          proId: resUnitProduct.proId,
          proUnit: { contains: resUnitProduct.unitName },
        },
        data: { status: 'COMPLETE' },
      });
    }
  }

  findByBarCodeId(id: number) {
    return this.productBarcodeRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ProductBarcodeUpdateInput) {
    return this.productBarcodeRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productBarcodeRepo.delete({ where: { id } });
  }

  async vender(query: any) {
    const data = {
      ...query,
    };
    delete data.key;
    console.log('🚀 ~ ProductBarcodeService ~ vender ~ data:', data);
    const pdBarcode = await this.productBarcodeRepo.findFrist({
      where: { proId: data.proId, unitName: data.unitName },
    });
    if (pdBarcode) {
      return await this.productBarcodeRepo.update({
        data,
        where: { barcodeId: pdBarcode.barcodeId },
      });
    }
    return await this.productBarcodeRepo.create({ data });
  }
}
