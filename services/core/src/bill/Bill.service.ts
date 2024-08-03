import { Injectable } from '@nestjs/common';
import { BillRepo } from './Bill.repo';
import { Prisma } from '@prisma/client';
import { FilterBillDto } from './dto/filter-bill.dto';
import { CreateBillByVenderDto } from './dto/vender-bill.dto';
import { CustomerRepo } from 'src/customer/customer.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';

@Injectable()
export class BillService {
  constructor(
    private billRepo: BillRepo,
    private billDetailRepo: BillDetailRepo,
    private customerRepo: CustomerRepo,
  ) {}
  create(createRoleDto: Prisma.BillCreateInput) {
    return this.billRepo.create({ data: createRoleDto });
  }

  async findAll(query: FilterBillDto, skip: number, take: number) {
    query = query || ({} as any);
    const where: Prisma.BillWhereInput = {
      createdAt: query.date
        ? {
            lte: new Date(query.date[0]),
            gte: new Date(query.date[1]),
          }
        : undefined,
      billId: query.billId ? query.billId : undefined,
      billStatus: { contains: query.billStatus ?? undefined },
      cusId: { contains: query.cusId ?? undefined },
      storeName: { contains: query.storeName ?? undefined },
    };
    const data = await this.billRepo.findMany({
      where,
      take: take,
      skip: skip,
      include: {
        billDetail: {
          orderBy: { id: 'asc' },
        },
      },
      orderBy: { id: 'asc' },
    });
    const result = await this.billRepo.findMany({
      where,
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  import(createRoleDto: Prisma.BillCreateManyInput) {
    return this.billRepo.createMany({ data: createRoleDto });
  }

  findByBillId(billId: string) {
    return this.billRepo.findFrist({
      where: { billId },
      include: { billDetail: true },
    });
  }

  update(billId: string, updateRoleDto: Prisma.BillUpdateInput) {
    return this.billRepo.update({
      where: { billId },
      data: updateRoleDto,
    });
  }

  remove(billId: string) {
    return this.billRepo.delete({ where: { billId } });
  }

  async vender(query: CreateBillByVenderDto) {
    const { action } = query;
    if (action === 'add') {
      return await this.billVenderActionCreate(query);
    }
    if (action === 'edit') {
    }
    throw new Error('action invalid');
    return query;
  }

  async billVenderActionCreate(query: CreateBillByVenderDto) {
    const {
      billId,
      cusId,
      proPriceTotal,
      paymentType,
      paymentPeriod,
      address,
    } = query;
    // find bill exist or not!
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    console.log('🚀 ~ BillService ~ billVenderActionCreate ~ bill:', bill);
    if (!bill) {
      // find customer for get store name
      const customer = await this.customerRepo.findFrist({
        where: { cusIdMembersoft: cusId },
      });
      console.log(
        '🚀 ~ BillService ~ billVenderActionCreate ~ customer:',
        customer,
      );
      if (!customer) {
        throw new Error('customer not found');
      }
      // set create bill data
      const billCreate: Prisma.BillCreateInput = {
        billId,
        cusId: customer.cusId,
        cusIdMembersoft: cusId,
        storeName: customer.storeName,
        totalPrice: proPriceTotal,
        billStatus: 'NEW',
        paymentType,
        paymentPeriod,
        shippingAddress: address,
      };
      console.log(
        '🚀 ~ BillService ~ billVenderActionCreate ~ billCreate:',
        billCreate,
      );
      // create bill
      const createBill = await this.billRepo.create({ data: billCreate });

      // // if create bill is successful
      if (createBill) {
        const billDetailCheck = await this.billDetailRepo.count({
          where: { billId: billId },
        });

        const proNumber = billDetailCheck ? Number(billDetailCheck) + 1 : 1;
        const billDetailCreate: Prisma.BillDetailCreateInput = {
          bill: {
            connect: {
              billId: billId,
            },
          },
          orderId: '',
          orderNum: proNumber.toString(),
          proId: query.proId,
          proNo: query.proId,
          proName: query.proName,
          proNum: query.proNum,
          proUnit: query.proUnit,
          proPrice: query.proPrice.toString(),
          proPriceTotal: proPriceTotal.toString(),
        };
        console.log(
          '🚀 ~ BillService ~ billVenderActionCreate ~ billDetailCreate:',
          billDetailCreate,
        );

        const createBillDetail = await this.billDetailRepo.create({
          data: billDetailCreate,
        });

        if (!createBillDetail) {
          throw new Error('Create bill detail failed');
        }

        return { status: 'created' };
      }

      throw new Error('Create bill failed');
    }

    const billDetailCheck = await this.billDetailRepo.count({
      where: { billId: billId },
    });
    const proNumber = billDetailCheck ? Number(billDetailCheck) + 1 : 1;
    const billDetailCreate: Prisma.BillDetailCreateInput = {
      bill: {
        connect: {
          billId: billId,
        },
      },
      orderId: '',
      orderNum: proNumber.toString(),
      proId: query.proId,
      proNo: query.proId,
      proName: query.proName,
      proNum: query.proNum,
      proUnit: query.proUnit,
      proPrice: query.proPrice.toString(),
      proPriceTotal: proPriceTotal.toString(),
    };

    const createBillDetail = await this.billDetailRepo.create({
      data: billDetailCreate,
    });

    if (!createBillDetail) {
      throw new Error('Create bill failed');
    }
    return { status: 'created' };
  }
}
