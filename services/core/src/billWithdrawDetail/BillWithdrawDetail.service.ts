import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { BillWithdrawDetailRepo } from './BillWithdrawDetail.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { BillWithdraw, BillWithdrawDetail, Prisma } from '@prisma/client';
import { ProductRepo } from 'src/product/product.repo';
import { FilterBillWithdrawDetailDto } from 'src/billDetail/dto/filter-bill-detail.dto';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { ShelfProductRepo } from 'src/shelfProduct/ShelfProduct.repo';
import { ProductBarcodeRepo } from 'src/productBarcode/ProductBarcode.repo';
import { BillUnitDetailRepo } from 'src/billUnitDetail/BillUnitDetail.repo';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
export class BillWithdrawDetailService {
  constructor(
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private billDetailRepo: BillDetailRepo,
    private productRepo: ProductRepo,
    private productUnitRepo: ProductUnitRepo,
    private shelfProductRepo: ShelfProductRepo,
    private productBarcodeRepo: ProductBarcodeRepo,
    private billUnitDetailRepo: BillUnitDetailRepo,
    private readonly prisma: PrismaService,
  ) {}

  async startBill(billId: string) {
    const dupBillDetails = await this.billWithdrawDetailRepo.findMany({
      where: { billId },
    });
    Logger.debug('Old Bill Withdraw Details :', dupBillDetails.length);
    if (dupBillDetails.length > 0) {
      Logger.error('Bill withdraw details have duplicate');
      throw new HttpException(
        'Bill withdraw details have duplicate',
        HttpStatus.BAD_REQUEST,
      );
    }
    const billDetail = await this.billDetailRepo.findMany({
      where: { billId },
    });
    Logger.debug('New Bill Withdraw Details :', billDetail.length);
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
        proUuid: item.proUuid,
        proNumLarge: item.proNumLarge,
        proNumLargeCheck: item.proNumLargeCheck,
        proUnitLarge: item.proUnitLarge,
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
        proNumLarge: createRoleDto.proNumLarge ?? null,
        proUnitLarge: createRoleDto.proUnitLarge ?? null,
        proUuid: createRoleDto.proUuid ?? null,
        proNumLargeCheck: createRoleDto.proNumLargeCheck ?? null,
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
    // const status = querys.status ?? undefined;
    const billUnitDetail = await this.billUnitDetailRepo.findMany({
      where: {
        billId: query.billId,
      },
    });
    if (!search) {
      //Find with out Search
      // const data = await this.billWithdrawDetailRepo.findMany({
      //   where: {
      //     billId: querys.billId,
      //   },
      //   ...(query.pagination && {
      //     skip: +query.pagination.skip,
      //     take: +query.pagination.take,
      //   }),
      //   orderBy: { id: 'asc' },
      // });
      const pageSql = query.pagination
        ? ` LIMIT ${+query.pagination.take} OFFSET ${+query.pagination.skip}`
        : '';
      const sql = `SELECT bwd.id,  
        bwdd_id as "bwddId" ,
        bill_id as "billId" ,
        order_num as "orderNum" ,
        bwd.pro_id as "proId" ,
        pro_no as "proNo" ,
        pro_name as "proName" ,
        pro_num as "proNum",
        pro_unit as "proUnit" ,
        pro_price as "proPrice" ,
        pro_price_total as "proPriceTotal" ,
        status as "status" ,bwd.create_at as "createAt" ,
        bwd.update_at as "updateAt" ,
        discount as discount ,
        pro_num_large as "proNumLarge",
        pro_num_large_check as "proNumLargeCheck",
        pro_unit_large as "proUnitLarge",
        pro_uuid as "proUuid" FROM (select * from bill_withdraw_detail where bill_id ='${querys.billId}') bwd LEFT JOIN shelf_product sp ON sp.pro_id = bwd.pro_id order by sp.shelf_id,bwd.pro_id ${pageSql}`;

      const data = (await this.prisma.$queryRaw(Prisma.raw(sql))) as any[];
      const resultBillDetail = await this.billDetailRepo.findMany({
        where: {
          billId: query.billId ? query.billId : undefined,
        },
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
      const productIdListUnit = await this.productUnitRepo.findMany({
        where: whereProductShelf,
      });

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
          resultBillDetail.find((x) => x.proUuid === bill.proUuid) ?? null,
        proUnits:
          productIdListUnit.filter((x) => x.proId === bill.proId) ?? null,
        billUnitDetail:
          billUnitDetail.filter(
            (x) => x.proNo === bill.proId && x.proUuid === bill.proUuid,
          ) ?? null,
      }));

      //Count Total
      const totalAll = await this.billWithdrawDetailRepo.count({
        where: { billId: querys.billId },
      });
      const totalComplete = await this.billWithdrawDetailRepo.count({
        where: { billId: querys.billId, status: 'COMPLETE' },
      });
      const totalIncomplete = await this.billWithdrawDetailRepo.count({
        where: { billId: querys.billId, status: { not: 'COMPLETE' } },
      });
      return {
        data: resultData,
        totalAll: totalAll,
        totalComplete: totalComplete,
        totalIncomplete: totalIncomplete,
      };
    } else {
      //Find with Search
      //Search bill detail
      const dataBillDetail = await this.billDetailRepo.findMany({
        where: {
          billId: query.billId ? query.billId : undefined,
        },
      });
      //Search Withdraw detail
      const data = await this.billWithdrawDetailRepo.findMany({
        where: {
          billId: query.billId ? query.billId : undefined,
        },
      });

      // Find Product IDs
      const productBarcode = await this.productBarcodeRepo.findFrist({
        where: { barcode: search },
      });
      if (data.length === 0) {
        return {
          data: [],
          totalAll: 0,
          totalComplete: 0,
          totalIncomplete: 0,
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
          { proId: productBarcode ? productBarcode.proId : undefined },
        ],
      };
      const productIdList = await this.productRepo.findMany({
        where: whereProduct,
      });

      const validProIds = new Set(productIdList.map((item) => item.proId));
      // const searchData = data.filter((item) => validProIds.has(item.proId));
      // const searchData = await this.billWithdrawDetailRepo.findMany({
      //   where: {
      //     proId: { in: [...validProIds] },
      //     billId: query.billId ? query.billId : undefined,
      //     ...(query.pagination && {
      //       skip: +query.pagination.skip,
      //       take: +query.pagination.take,
      //     }),
      //   },
      // });
      const pageSql = query.pagination
        ? ` LIMIT ${+query.pagination.take} OFFSET ${+query.pagination.skip}`
        : '';
      const sql = `SELECT bwd.id,  bwdd_id as "bwddId" , bill_id as "billId" , order_num as "orderNum" , bwd.pro_id as "proId" , pro_no as "proNo" , pro_name as "proName" , pro_num as "proNum", pro_unit as "proUnit" , pro_price as "proPrice" , pro_price_total as "proPriceTotal" , status as "status" ,bwd.create_at as "createAt" ,bwd.update_at as "updateAt" ,discount as discount ,pro_num_large as "proNumLarge", pro_num_large_check as "proNumLargeCheck", pro_unit_large as "proUnitLarge", pro_uuid as "proUuid" FROM (select * from bill_withdraw_detail where bill_id ='${querys.billId}') bwd LEFT JOIN shelf_product sp ON sp.pro_id = bwd.pro_id order by sp.shelf_id ${pageSql} `;
      const searchData = (await this.prisma.$queryRaw(
        Prisma.raw(sql),
      )) as any[];
      const proIds = new Set(
        data.map((bill: BillWithdrawDetail) => bill.proId),
      );

      const listProId = Array.from(proIds) as string[];
      const whereProductShelf: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdListShelf = await this.shelfProductRepo.findMany({
        where: whereProductShelf,
      });

      const productIdListUnit = await this.productUnitRepo.findMany({
        where: whereProductShelf,
      });
      let resultData = searchData
        .filter((data) => validProIds.has(data.proId))
        .map((bill: BillWithdrawDetail) => ({
          ...bill,
          proImage:
            productIdList.find((item) => item.proId === bill.proId).image ?? '',
          stock:
            productIdList.find((item) => item.proId === bill.proId)?.stock ?? 0,
          shelfId: productIdListShelf.map((x) => x.proId === bill.proId)
            ? productIdListShelf.find((x) => x.proId === bill.proId)
              ? productIdListShelf.find((x) => x.proId === bill.proId).shelfId
              : null
            : null,
          billDetail:
            dataBillDetail.find((x) => x.proUuid === bill.proUuid) ?? null,
          proUnits:
            productIdListUnit.filter((x) => x.proId === bill.proId) ?? null,
          billUnitDetail:
            billUnitDetail.filter(
              (x) => x.proNo === bill.proId && x.proUuid === bill.proUuid,
            ) ?? null,
        }));

      //Count Data
      const countTotal = await this.billWithdrawDetailRepo.count({
        where: {
          // proId: { in: [...validProIds] },
          billId: query.billId ? query.billId : undefined,
        },
      });
      const countComplete = await this.billWithdrawDetailRepo.count({
        where: {
          // proId: { in: [...validProIds] },
          billId: query.billId ? query.billId : undefined,
          status: 'COMPLETE',
        },
      });
      const countIncomplete = await this.billWithdrawDetailRepo.count({
        where: {
          // proId: { in: [...validProIds] },
          billId: query.billId ? query.billId : undefined,
          status: { not: 'COMPLETE' },
        },
      });

      return {
        data: resultData,
        totalAll: countTotal,
        totalComplete: countComplete,
        totalIncomplete: countIncomplete,
      };
    }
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
  async findByBillIdAndProId(billId: string, proId: string, proUuid: string) {
    return this.billWithdrawDetailRepo.findFrist({
      where: { billId, proId: proId, proUuid },
    });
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
