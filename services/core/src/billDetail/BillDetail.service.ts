import { Injectable } from '@nestjs/common';
import { BillDetailRepo } from './BillDetail.repo';
import { BillDetail, Prisma } from '@prisma/client';
import { FilterBillDetailDto } from './dto/filter-bill-detail.dto';
import { ProductRepo } from 'src/product/product.repo';
import { StockSyncService } from 'src/stockSync/stock-sync.service';

@Injectable()
export class BillDetailService {
  constructor(
    private billDetailRepo: BillDetailRepo,
    private productRepo: ProductRepo,
    private stockSync: StockSyncService,
  ) {}
  async create(createRoleDto: Prisma.BillDetailCreateInput) {
    const res = await this.billDetailRepo.create({ data: createRoleDto });
    this.stockSync.touch(res?.billId, 'core');
    return res;
  }

  async findAll(query: FilterBillDetailDto, skip: number, take: number) {
    query = query || ({} as any);
    const { search } = query;
    const where: Prisma.BillDetailWhereInput = {
      createdAt: query.date
        ? {
            lte: new Date(query.date[0]),
            gte: new Date(query.date[1]),
          }
        : undefined,
      billId: query.billId ? query.billId : undefined,
    };
    if (!search) {
      const data = await this.billDetailRepo.findMany({
        where,
        take: take,
        skip: skip,
        select: {
          id: true,
          billDetailId: true,
          billId: true,
          orderNum: true,
          proId: true,
          proNum: true,
          proName: true,
          proUnit: true,
          proPrice: true,
          proPriceTotal: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { id: 'asc' },
      });

      const total = await this.billDetailRepo.count({
        where: where,
      });
      return {
        data,
        total,
      };
    }
    const data = await this.billDetailRepo.findMany({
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
      proId: { in: data.map((bill: BillDetail) => bill.proId) },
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
      data: searchData,
    };
  }

  async findByQuery(query: FilterBillDetailDto) {
    query = query || ({} as any);
    const { search } = query;
    const where: Prisma.BillDetailWhereInput = {
      billId: query.billId ? query.billId : undefined,
    };
    if (!search) {
      const data = await this.billDetailRepo.findMany({
        where,
      });
      const proIds = new Set(data.map((bill: BillDetail) => bill.proId));
      const listProId = Array.from(proIds) as string[];
      const whereProduct: Prisma.ProductWhereInput = {
        proId: { in: listProId },
      };
      const productIdList = await this.productRepo.findMany({
        where: whereProduct,
      });
      return data.map((bill: BillDetail) => ({
        ...bill,
        proImage: productIdList.find((item) => item.proId === bill.proId)
          ? productIdList.find((item) => item.proId === bill.proId).image
          : null,
      }));
    }
    if (!query.billId) {
      return [];
    }
    const data = await this.billDetailRepo.findMany({
      where: {
        billId: query.billId ? query.billId : undefined,
      },
    });
    if (data.length === 0) {
      return [];
    }
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: data.map((bill: BillDetail) => bill.proId) },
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
    return searchData.map((bill: BillDetail) => ({
      ...bill,
      proImage:
        productIdList.find((item) => item.proId === bill.proId).image ?? '',
    }));
  }

  async findBysql(billId: string, skip: number, take: number) {
    const sql = `select
    billd.id,
    billd.bill_detail_id as "billDetailId",
    billd.bill_id as "billId",
    billd.order_id as "orderId",
    billd.order_num as "orderNum",
    billd.pro_id as "proId",
    billd.pro_no as "proNum",
    billd.pro_name as "proName",
    billd.pro_num as "proNum",
    billd.pro_unit as "proUnit",
    billd.pro_price as "proPrice",
    billd.pro_price_total as "proPriceTotal",
    billd.create_at  as "createdAt",
    billd.update_at as "updatedAt",
    bwd.status
    from
      bill_detail billd
    left join bill_withdraw_detail bwd on bwd.bill_id = billd.bill_id and bwd.pro_no = billd.pro_no 
    where billd.bill_id ='${billId}'
    order by billd.bill_detail_id 
    limit ${take} offset ${skip}`;
    const data = await this.billDetailRepo.sql(sql);
    const count = await this.billDetailRepo.count({
      where: { billId: billId },
    });
    return {
      data,
      count,
    };
  }

  findBySearch(billDetailId: string) {
    return this.billDetailRepo.findMany({
      where: { billDetailId },
    });
  }

  findByBillDetailId(billDetailId: string) {
    return this.billDetailRepo.findFrist({ where: { billDetailId } });
  }

  async findByBillId(billId: string) {
    const data = await this.billDetailRepo.findMany({ where: { billId } });
    const proIds = new Set(data.map((bill: BillDetail) => bill.proId));
    const listProId = Array.from(proIds) as string[];
    const whereProduct: Prisma.ProductWhereInput = {
      proId: { in: listProId },
    };
    const productIdList = await this.productRepo.findMany({
      where: whereProduct,
    });
    return {
      data: data.map((bill: BillDetail) => ({
        ...bill,
        proImage: productIdList.find((item) => item.proId === bill.proId).image,
      })),
    };
  }

  // แก้/ลบบรรทัดบิล → ให้ inventory ปรับสต๊อกตามสภาพบิลใหม่
  async update(billDetailId: string, updateRoleDto: Prisma.BillDetailUpdateInput) {
    const res = await this.billDetailRepo.update({
      where: { billDetailId },
      data: updateRoleDto,
    });
    this.stockSync.touch(res?.billId, 'core');
    return res;
  }

  async remove(billDetailId: string) {
    const res = await this.billDetailRepo.delete({ where: { billDetailId } });
    this.stockSync.touch(res?.billId, 'core');
    return res;
  }
}
