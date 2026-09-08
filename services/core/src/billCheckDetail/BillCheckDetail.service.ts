import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { BillCheckDetailRepo } from './BillCheckDetail.repo';
import { Prisma, BillCheckDetail } from '@prisma/client';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { FilterBillCheckDetailDto } from './dto/filter-bill-detail.dto';
import { ProductRepo } from 'src/product/product.repo';
import { ShelfProductRepo } from 'src/shelfProduct/ShelfProduct.repo';
import { ProductBarcodeRepo } from 'src/productBarcode/ProductBarcode.repo';
import { BillRepo } from 'src/bill/Bill.repo';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillUnitDetailRepo } from 'src/billUnitDetail/BillUnitDetail.repo';

@Injectable()
export class BillCheckDetailService {
  constructor(
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private billCheckDetailRepo: BillCheckDetailRepo,
    private billRepo: BillRepo,
    private productUnitRepo: ProductUnitRepo,
    private billDetailRepo: BillDetailRepo,
    private productRepo: ProductRepo,
    private shelfProductRepo: ShelfProductRepo,
    private productBarcodeRepo: ProductBarcodeRepo,
    private billUnitDetailRepo: BillUnitDetailRepo,
    private readonly prisma: PrismaService,
  ) {}

  async startBill(billId: string) {
    const dupBillDetails = await this.billCheckDetailRepo.findMany({
      where: { billId },
    });
    Logger.debug('Old Bill Check Details :', dupBillDetails.length);
    if (dupBillDetails.length > 0) {
      Logger.error('Bill check details have duplicate');
      throw new HttpException(
        'Bill check details have duplicate',
        HttpStatus.BAD_REQUEST,
      );
    }
    const billDetail = await this.billDetailRepo.findMany({
      where: { billId },
    });
    Logger.debug('New Bill Withdraw Details :', billDetail.length);
    const data = await Promise.all(
      billDetail.map((item) => ({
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
    );
    return this.billCheckDetailRepo.createMany({
      data: data,
    });
  }

  create(createRoleDto: Prisma.BillCheckDetailCreateInput) {
    return this.billCheckDetailRepo.create({ data: createRoleDto });
  }

  async findAll(query: FilterBillCheckDetailDto, skip: number, take: number) {
    return this.findAllByQuery(query, skip, take);
  }
  async findByQuery(query: FilterBillCheckDetailDto) {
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
      const pageSql = query.pagination
        ? ` LIMIT ${+query.pagination.take} OFFSET ${+query.pagination.skip}`
        : '';
      const sql = `SELECT bcd.id,  bcd_id as "bcdId" , bill_id as "billId" , order_num as "orderNum" , bcd.pro_id as "proId" , pro_no as "proNo" , pro_name as "proName" , pro_num as "proNum", pro_unit as "proUnit" , pro_price as "proPrice" , pro_price_total as "proPriceTotal" , status as "status" ,bcd.create_at as "createAt" ,bcd.update_at as "updateAt" ,discount as discount ,pro_num_large as "proNumLarge", pro_num_large_check as "proNumLargeCheck", pro_unit_large as "proUnitLarge", pro_uuid as "proUuid" FROM (select * from bill_check_detail where bill_id ='${querys.billId}') bcd LEFT JOIN shelf_product sp ON sp.pro_id = bcd.pro_id order by sp.shelf_id,bcd.pro_id ${pageSql} `;
      const data = (await this.prisma.$queryRaw(Prisma.raw(sql))) as any[];

      const resultBillDetail = await this.billDetailRepo.findMany({
        where: {
          billId: query.billId ? query.billId : undefined,
        },
      });

      const proIds = new Set([
        ...data.map((bill: BillCheckDetail) => bill.proId),
      ]);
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

      const resultData = data.map((bill: BillCheckDetail) => ({
        ...bill,
        proImage: productIdList.find((item) => item.proId === bill.proId)
          ? productIdList.find((item) => item.proId === bill.proId).image
          : null,
        stock: productIdListShelf.map((x) => x.proId === bill.proId)
          ? productIdList.find((item) => item.proId === bill.proId)?.stock
          : 0,
        shelfId: productIdListShelf.map((x) => x.proId === bill.proId)
          ? productIdListShelf.find((x) => x.proId === bill.proId)?.shelfId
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
      const totalAll = await this.billCheckDetailRepo.count({
        where: { billId: querys.billId },
      });
      const totalComplete = await this.billCheckDetailRepo.count({
        where: { billId: querys.billId, status: 'COMPLETE' },
      });
      const totalIncomplete = await this.billCheckDetailRepo.count({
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
      //Search Check detail
      const data = await this.billCheckDetailRepo.findMany({
        where: {
          billId: query.billId ? query.billId : undefined,
        },
      });
      //Search Product detail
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
        proId: { in: data.map((bill: BillCheckDetail) => bill.proId) },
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
      // const searchData = await this.billCheckDetailRepo.findMany({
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
      const sql = `SELECT bcd.id,  bcd_id as "bcdId" , bill_id as "billId" , order_num as "orderNum" , bcd.pro_id as "proId" , pro_no as "proNo" , pro_name as "proName" , pro_num as "proNum", pro_unit as "proUnit" , pro_price as "proPrice" , pro_price_total as "proPriceTotal" , status as "status" ,bcd.create_at as "createAt" ,bcd.update_at as "updateAt" ,discount as discount ,pro_num_large as "proNumLarge", pro_num_large_check as "proNumLargeCheck", pro_unit_large as "proUnitLarge", pro_uuid as "proUuid" FROM (select * from bill_check_detail where bill_id ='${querys.billId}') bcd LEFT JOIN shelf_product sp ON sp.pro_id = bcd.pro_id order by sp.shelf_id ${pageSql} `;
      const searchData = (await this.prisma.$queryRaw(
        Prisma.raw(sql),
      )) as any[];
      const proIds = new Set([
        ...data.map((bill: BillCheckDetail) => bill.proId),
      ]);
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
        .map((bill: BillCheckDetail) => ({
          ...bill,
          proImage:
            productIdList.find((item) => item.proId === bill.proId).image ?? '',
          stock:
            productIdList.find((item) => item.proId === bill.proId)?.stock ?? 0,
          shelfId: productIdListShelf.find((x) => x.proId === bill.proId)
            ? productIdListShelf.find((x) => x.proId === bill.proId).shelfId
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

      //Count Total
      const totalAll = await this.billCheckDetailRepo.count({
        where: { billId: querys.billId },
      });
      const totalComplete = await this.billCheckDetailRepo.count({
        where: { billId: querys.billId, status: 'COMPLETE' },
      });
      const totalIncomplete = await this.billCheckDetailRepo.count({
        where: { billId: querys.billId, status: { not: 'COMPLETE' } },
      });

      return {
        data: resultData,
        totalAll: totalAll,
        totalComplete: totalComplete,
        totalIncomplete: totalIncomplete,
      };
    }
  }
  async findAllByQuery(
    query: FilterBillCheckDetailDto,
    skip: number | undefined,
    take: number | undefined,
  ) {
    const querys = query || ({} as any);
    const search = querys.search ?? undefined;

    if (!search) {
      const data = await this.billCheckDetailRepo.findMany({
        where: { ...querys },
        ...(take && { take: take }),
        ...(skip && { skip: skip }),
        orderBy: { id: 'asc' },
      });
      const result = await this.billCheckDetailRepo.findMany({
        where: { ...querys },
      });
      const proIds = new Set(data.map((bill: BillCheckDetail) => bill.proId));
      const listProId = Array.from(proIds);
      const whereProduct: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdList = await this.productRepo.findMany({
        where: whereProduct,
      });
      const total = result.length ?? 0;
      return {
        data: data.map((bill: BillCheckDetail) => ({
          ...bill,
          proImage: productIdList.find((item) => item.proId === bill.proId)
            ? productIdList.find((item) => item.proId === bill.proId).image
            : null,
        })),
        total,
      };
    }
    const data = await this.billCheckDetailRepo.findMany({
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
      proId: { in: data.map((bill: BillCheckDetail) => bill.proId) },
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
      data: searchData.map((bill: BillCheckDetail) => ({
        ...bill,
        proImage:
          productIdList.find((item) => item.proId === bill.proId).image ?? '',
      })),
    };
  }

  findByBillCheckDetailId(bcdId: string) {
    return this.billCheckDetailRepo.findFrist({ where: { bcdId } });
  }
  findByBillIdAndProId(billId: string, proId: string, proUuid: string) {
    return this.billCheckDetailRepo.findFrist({
      where: { billId, proId: proId, proUuid },
    });
  }
  findByBillId(billId: string) {
    return this.billCheckDetailRepo.findFrist({ where: { billId } });
  }

  update(bcdId: string, updateRoleDto: Prisma.BillCheckDetailUpdateInput) {
    return this.billCheckDetailRepo.update({
      where: { bcdId },
      data: updateRoleDto,
    });
  }

  remove(bcdId: string) {
    return this.billCheckDetailRepo.delete({ where: { bcdId } });
  }

  reset(billId: string) {
    return this.billCheckDetailRepo.updateMany({
      where: { billId },
      data: {
        status: 'NEW',
      },
    });
  }

  async validateDuplicate(bcdId: string) {
    const count = await this.billCheckDetailRepo.count({
      where: {
        bcdId: bcdId,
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

  async validateProductNum(bcdId: string, proNum: number) {
    const checkProNum = await this.billCheckDetailRepo.findFrist({
      where: { bcdId },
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

  async validateProductUnit(bcdId: string, proId: string, proUnitId: string) {
    const productUnit = await this.productUnitRepo.findFrist({
      where: { id: +proUnitId },
      select: { unitName: true },
    });
    const checkProUnit = await this.billCheckDetailRepo.findFrist({
      where: { bcdId },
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

  async validateEndBillCheck(billId: string) {
    const validateData = await this.billCheckDetailRepo.count({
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

  async findBillScanner(query: FilterBillCheckDetailDto) {
    const querys = query || ({} as any);
    const search = querys.search ?? undefined;
    const status = querys.status ?? undefined;
    console.log(search);
    const sql = `select distinct
          bcd.bcd_id  as "bcdId" ,
          bcd.bill_id as "billId" ,
          bcd.order_num as "orderNum" ,
          bcd.pro_id as "proId" ,
          bcd.pro_unit as "proUnit" ,
          bcd.pro_price as "proPrice" ,
          bcd.pro_price_total as "proPriceTotal" ,
	        b.total_price as "totalPrice",
          bcd.pro_name as "proName" ,
	        bcd.pro_no as "proNo",
          bcd.status as "status" ,
          bcd.pro_num as "proNum",
          bcd.discount as "discount" ,
          sp.shelf_id as "shelfId",
	        bcd.pro_uuid as "proUuid",
          p.image,
	        CASE 
              WHEN bcd.pro_unit = pu.unit_name THEN
                  COALESCE(bcd.pro_num::int , 0) - COALESCE(bd.pro_num::int , 0)
              ELSE
                  0
          END AS "countStock",
          pb.barcode as "barcode"
        from
          bill_check_detail bcd
          left join bill b on b.bill_id = bcd.bill_id
          left join bill_detail bd on bd.bill_id = bcd.bill_id and bd.order_num = bcd.order_num 
          left join product_unit pu on pu.pro_id = bcd.pro_id 
          left join shelf_product sp on sp.pro_id = bcd.pro_id 
          left join product p on bcd.pro_id = p.pro_id 
          left join product_barcode pb on pb.pro_id = p.pro_id
        where
          bcd.bill_id = '${query.billId}'
          and 
          (
            (bcd.pro_unit = pu.unit_name ) 
            and 
            ((
            pb.barcode = '${search}' 
            ) or (p.barcode = '${search}'))
          ) limit 1
          `;

    return await this.billCheckDetailRepo.sql(sql);
  }
  async updateBillCheck(
    billId: string,
    bcdId: string,
    body: {
      id: number;
      bcdId?: string;
      billId: string;
      orderNum: string;
      proId: string;
      proImage: string;
      proNo?: string | null;
      proName?: string | null;
      proNum?: number;
      proUnit?: string | null;
      proPrice?: string | null;
      proPriceTotal?: string | null;
      status?: string | null;
      createdAt?: Date | string | null;
      updatedAt?: Date | string | null;
      shelfId?: string;
      stock?: number;
      countStock?: number;
      totalPrice: number;
      proUuid: string;
    },
  ) {
    try {
      const {
        proId,
        proUnit,
        proNum,
        proPrice,
        totalPrice,
        proPriceTotal,
        proUuid,
      } = body;

      const unit = await this.productUnitRepo.findFrist({
        where: { proId, unitName: proUnit },
      });

      let newProPriceTotal = 0;

      if (unit) {
        const calculatedTotal = proPrice
          ? (+proPrice / unit.unitNumPrice) * Number(proNum)
          : 0;
        newProPriceTotal = Math.round(calculatedTotal * 100) / 100;
      }

      const updatedTotalPrice =
        Number(totalPrice || 0) - Number(proPriceTotal) + newProPriceTotal;

      await this.billRepo.update({
        where: { billId },
        data: { totalPrice: updatedTotalPrice },
      });

      await this.billCheckDetailRepo.update({
        where: { bcdId },
        data: {
          proNum,
          proUnit,
          proPriceTotal,
          status: 'COMPLETE',
        },
      });

      const withdrawDetail = await this.billWithdrawDetailRepo.findFrist({
        where: { billId, proId: proId, proUuid: proUuid },
        select: { bwddId: true },
      });

      if (withdrawDetail?.bwddId) {
        await this.billWithdrawDetailRepo.update({
          where: { bwddId: String(withdrawDetail.bwddId) },
          data: {
            proNum,
            proUnit,
            proPriceTotal,
          },
        });
      }

      return {
        status: 200,
        message: 'success',
      };
    } catch (error) {
      return error;
    }
  }
}
