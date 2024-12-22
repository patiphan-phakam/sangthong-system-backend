import { Injectable, Logger } from '@nestjs/common';
import { BillWithdrawDetailRepo } from './BillWithdrawDetail.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { BillWithdraw, BillWithdrawDetail, Prisma } from '@prisma/client';
import { ProductRepo } from 'src/product/product.repo';
import { FilterBillWithdrawDetailDto } from 'src/billDetail/dto/filter-bill-detail.dto';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { ShelfProductRepo } from 'src/shelfProduct/ShelfProduct.repo';

@Injectable()
export class BillWithdrawDetailService {
  constructor(
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private billDetailRepo: BillDetailRepo,
    private productRepo: ProductRepo,
    private productUnitRepo: ProductUnitRepo,
    private shelfProductRepo: ShelfProductRepo,
  ) {}

  async startBill(billId: string) {
    const billDetail = await this.billDetailRepo.findMany({
      where: { billId },
    });
    return this.billWithdrawDetailRepo.createMany({
      data: billDetail.map((item) => ({
        billId: item.billId,
        proName: item.proName,
        proId: item.proId,
        proNum: item.proNum,
        proNo: item.proNo,
        proUnit: item.proUnit,
        proPrice: item.proPrice,
        proPriceTotal: item.proPriceTotal,
        orderNum: item.orderNum,
        status: 'NEW',
        discount: item.discount,
      })),
    });
  }

  create(createRoleDto: Prisma.BillWithdrawDetailCreateManyInput) {
    return this.billWithdrawDetailRepo.create({
      data: {
        bill: {
          connect: {
            billId: createRoleDto.billId,
          },
        },
        proName: createRoleDto.proName,
        proId: createRoleDto.proId,
        proNum: createRoleDto.proNum,
        proNo: createRoleDto.proNo,
        proUnit: createRoleDto.proUnit,
        proPrice: createRoleDto.proPrice,
        proPriceTotal: createRoleDto.proPriceTotal,
        orderNum: createRoleDto.orderNum,
        status: 'SUCCESS',
      },
    });
  }

  async findAll(
    query: FilterBillWithdrawDetailDto,
    skip: number,
    take: number,
  ) {
    return this.findAllByQuery(query, skip, take);
  }
  async findByQuery(query: FilterBillWithdrawDetailDto) {
    const querys = query || ({} as any);
    const search = querys.search ?? undefined;
    const status = querys.status ?? undefined;
    if (!search) {
      const data = await this.billWithdrawDetailRepo.findMany({
        where: { ...querys },
        orderBy: { id: 'asc' },
      });
      Logger.debug(querys);
      const result = await this.billWithdrawDetailRepo.findMany({
        where: { ...querys },
      });

      const resultBillDetail = await this.billDetailRepo.findMany({
        where: { ...querys },
      });

      const proIds = new Set(
        data.map((bill: BillWithdrawDetail) => bill.proId),
      );
      const listProId = Array.from(proIds) as string[];
      const whereProduct: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdList = await this.productRepo.findMany({
        where: whereProduct,
      });

      const whereProductShelf: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdListShelf = await this.shelfProductRepo.findMany({
        where: whereProductShelf,
      });

      const total = result.length ?? 0;

      const resultData = data.map((bill: BillWithdrawDetail) => ({
        ...bill,
        proImage: productIdList.find((item) => item.proId === bill.proId)
          ? productIdList.find((item) => item.proId === bill.proId).image
          : null,
        stock: productIdList.find((item) => item.proId === bill.proId)
          ? productIdList.find((item) => item.proId === bill.proId).stock
          : 0,
        shelfId: productIdListShelf.find((x) => x.proId === bill.proId)
          ? productIdListShelf.find((x) => x.proId === bill.proId).shelfId
          : null,
        billDetail:
          resultBillDetail.find((x) => x.proId === bill.proId) ?? null,
      }));
      return {
        data: resultData.sort((a, b) => {
          if (a.shelfId === null) return 1;
          if (b.shelfId === null) return -1;
          return a.shelfId.localeCompare(b.shelfId);
        }),
        totalAll: total,
        totalComplete:
          result.filter((x) => x.status === 'COMPLETE').length ?? 0,
      };
    }
    const data = await this.billWithdrawDetailRepo.findMany({
      where: {
        ...(status && { status }),
        billId: query.billId ? query.billId : undefined,
      },
    });

    const dataBillDetail = await this.billDetailRepo.findMany({
      where: {
        billId: query.billId ? query.billId : undefined,
      },
    });

    if (data.length === 0) {
      return {
        data: [],
        total: 0,
      };
    }
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: data.map((bill: BillWithdrawDetail) => bill.proId) },
      OR: [
        { barcode: search ? { contains: search } : undefined },
        {
          nameThai: search ? { contains: search } : undefined,
        },
        {
          nameEnglish: search ? { contains: search } : undefined,
        },
        {
          indications: search ? { contains: search } : undefined,
        },
        {
          proId: search ? { contains: search } : undefined,
        },
      ],
    };
    const productIdList = await this.productRepo.findMany({
      where: whereProduct,
    });
    const validProIds = new Set(productIdList.map((item) => item.proId));
    const searchData = data.filter((item) => validProIds.has(item.proId));
    const proIds = new Set(data.map((bill: BillWithdrawDetail) => bill.proId));
    const listProId = Array.from(proIds) as string[];
    const whereProductShelf: Prisma.ProductWhereInput = {
      proId: { in: listProId },
    };
    const productIdListShelf = await this.shelfProductRepo.findMany({
      where: whereProductShelf,
    });
    const resultData = searchData.map((bill: BillWithdrawDetail) => ({
      ...bill,
      proImage:
        productIdList.find((item) => item.proId === bill.proId).image ?? '',
      stock: productIdList.find((item) => item.proId === bill.proId).stock ?? 0,
      shelfId: productIdListShelf.map((x) => x.proId === bill.proId)
        ? productIdListShelf.find((x) => x.proId === bill.proId).shelfId
        : null,
      billDetail: dataBillDetail.find((x) => x.proId === bill.proId) ?? null,
    }));
    return {
      data: resultData.sort((a, b) => {
        if (a.shelfId === null) return 1;
        if (b.shelfId === null) return -1;
        return a.shelfId.localeCompare(b.shelfId);
      }),
      totalAll: searchData.length,
      totalComplete:
        searchData.filter((x) => x.status === 'COMPLETE').length ?? 0,
    };
  }
  async findAllByQuery(
    query: FilterBillWithdrawDetailDto,
    skip: number | undefined,
    take: number | undefined,
  ) {
    const querys = query || ({} as any);
    const search = querys.search ?? undefined;

    if (!search) {
      const data = await this.billWithdrawDetailRepo.findMany({
        where: { ...querys },
        ...(take && { take: take }),
        ...(skip && { skip: skip }),
        orderBy: { id: 'asc' },
      });
      const result = await this.billWithdrawDetailRepo.findMany({
        where: { ...querys },
      });
      const proIds = new Set(
        data.map((bill: BillWithdrawDetail) => bill.proId),
      );
      const listProId = Array.from(proIds) as string[];
      const whereProduct: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdList = await this.productRepo.findMany({
        where: whereProduct,
      });
      const total = result.length ?? 0;
      return {
        data: data.map((bill: BillWithdrawDetail) => ({
          ...bill,
          proImage: productIdList.find((item) => item.proId === bill.proId)
            ? productIdList.find((item) => item.proId === bill.proId).image
            : 0,
        })),
        total,
      };
    }
    const data = await this.billWithdrawDetailRepo.findMany({
      where: {
        billId: query.billId ? query.billId : undefined,
      },
    });
    if (data.length === 0) {
      return {
        data: [],
        total: 0,
      };
    }
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: data.map((bill: BillWithdrawDetail) => bill.proId) },
      OR: [
        { barcode: search ? { contains: search } : undefined },
        {
          nameThai: search ? { contains: search } : undefined,
        },
        {
          nameEnglish: search ? { contains: search } : undefined,
        },
        {
          indications: search ? { contains: search } : undefined,
        },
        {
          proId: search ? { contains: search } : undefined,
        },
      ],
    };
    const productIdList = await this.productRepo.findMany({
      where: whereProduct,
    });
    const validProIds = new Set(productIdList.map((item) => item.proId));
    const searchData = data.filter((item) => validProIds.has(item.proId));

    return {
      data: searchData.map((bill: BillWithdrawDetail) => ({
        ...bill,
        proImage:
          productIdList.find((item) => item.proId === bill.proId).image ?? '',
      })),
    };
  }
  async findByBillWithdrawDetailId(bwddId: string) {
    return this.billWithdrawDetailRepo.findFrist({ where: { bwddId } });
  }

  async findByBillId(billId: string) {
    const data = await this.billWithdrawDetailRepo.findMany({
      where: { billId },
    });
    const proIds = new Set(data.map((bill: BillWithdrawDetail) => bill.proId));
    const listProId = Array.from(proIds) as string[];
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: listProId },
    };
    const productIdList = await this.productRepo.findMany({
      where: whereProduct,
    });
    return {
      data: data.map((bill: BillWithdrawDetail) => ({
        ...bill,
        proImage:
          productIdList.find((item) => item.proId === bill.proId).image ?? '',
      })),
    };
  }

  async update(
    bwddId: string,
    updateRoleDto: Prisma.BillWithdrawDetailUpdateInput,
  ) {
    return this.billWithdrawDetailRepo.update({
      where: { bwddId },
      data: updateRoleDto,
    });
  }

  reset(billId: string) {
    return this.billWithdrawDetailRepo.updateMany({
      where: { billId },
      data: {
        status: 'NEW',
      },
    });
  }

  async remove(bwddId: string) {
    return this.billWithdrawDetailRepo.delete({ where: { bwddId } });
  }

  async validateDuplicate(bwddId: string) {
    const count = await this.billWithdrawDetailRepo.count({
      where: {
        bwddId: bwddId,
        status: 'COMPLETE',
      },
    });
    if (count > 0) {
      return {
        statusCode: 200,
        message: 'มีการลงข้อมูลไปแล้ว',
        error: 'Bad Request',
      };
    }
  }

  async validateProductNum(bwddId: string, proNum: number) {
    const checkProNum = await this.billWithdrawDetailRepo.findFrist({
      where: { bwddId },
      select: { proNum: true },
    });
    if (+checkProNum.proNum !== proNum) {
      return {
        statusCode: 200,
        message: 'จำนวนใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }

  async validateProductUnit(bwddId: string, proId: string, proUnitId: string) {
    const productUnit = await this.productUnitRepo.findFrist({
      where: { id: +proUnitId },
      select: { unitName: true },
    });
    const checkProUnit = await this.billWithdrawDetailRepo.findFrist({
      where: { bwddId },
      select: { proUnit: true },
    });
    if (String(productUnit.unitName) !== String(checkProUnit.proUnit)) {
      return {
        statusCode: 200,
        message: 'หน่วยใม่ถูกต้อง!',
        error: 'Bad Request',
      };
    }
  }

  async validateEndBillWithDraw(billId: string) {
    const validateData = await this.billWithdrawDetailRepo.count({
      where: {
        billId: billId,
        status: { in: ['INPROGRESS', 'NEW'] },
      },
    });
    if (validateData > 0)
      return {
        statusCode: 200,
        message: 'กรุณาเช็คบิลให้ครบถ้วน',
        error: 'Bad Request',
      };
  }
}
