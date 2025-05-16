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
  async create(createRoleDto: Prisma.ProductBarcodeCreateInput) {
    // const pdBarcode = await this.productBarcodeRepo.findFrist({
    //   where: { proId: createRoleDto.proId, unitName: createRoleDto.unitName },
    // });
    // if (pdBarcode) {
    //   return await this.productBarcodeRepo.update({
    //     data: createRoleDto,
    //     where: { barcodeId: pdBarcode.barcodeId },
    //   });
    // }
    return await this.productBarcodeRepo.create({ data: createRoleDto });
  }

  async findAll(query?: object, skip?: number, take?: number) {
    if (skip || take) {
      const data = await this.productBarcodeRepo.findMany({
        where: { ...query },
        skip: skip,
        take: take,
        orderBy: { id: 'asc' },
      });
      const result = await this.productBarcodeRepo.findMany({
        where: { ...query },
      });
      const total = result.length ?? 0;
      return {
        data,
        total,
      };
    } else {
      return this.productBarcodeRepo.findAll();
    }
  }

  async checkCreate(query?: { prodId: string; barcode: string }) {
    const checkDataProId = await this.productBarcodeRepo.findFrist({
      where: { proId: query?.prodId },
    });
    const checkDataBarcode = await this.productBarcodeRepo.findFrist({
      where: { barcode: query?.barcode },
    });
    return {
      proId: checkDataProId ? 200 : 500,
      barcode: checkDataBarcode ? 200 : 500,
    };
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
          // proUnit: { contains: resUnitProduct.unitName },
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
          // proUnit: { contains: resUnitProduct.unitName },
        },
        data: { status: 'COMPLETE' },
      });
    }
  }

  findById(id: number) {
    return this.productBarcodeRepo.findFrist({ where: { id } });
  }

  findByBarCodeId(barcodeId: string) {
    return this.productBarcodeRepo.findFrist({ where: { barcodeId } });
  }

  update(barcodeId: string, updateRoleDto: Prisma.ProductBarcodeUpdateInput) {
    return this.productBarcodeRepo.update({
      where: { barcodeId },
      data: updateRoleDto,
    });
  }

  remove(barcodeId: string) {
    return this.productBarcodeRepo.delete({ where: { barcodeId } });
  }

  async vender(query: any) {
    const data = {
      ...query,
    };
    delete data.key;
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
