import { Injectable, NotFoundException } from '@nestjs/common';
import { BillRepo } from './Bill.repo';
import { Prisma } from '@prisma/client';
import { FilterBillDto } from './dto/filter-bill.dto';
import { CreateBillByVenderDto } from './dto/vender-bill.dto';
import { CustomerRepo } from 'src/customer/customer.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { IsNumber } from 'class-validator';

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
    if (action === 'delete') {
      return await this.billVenderActionDelete(query);
    }
    if (action === 'cancel') {
      return await this.billVenderActionCancel(query);
    }
    throw new Error('action invalid');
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
    if (!bill) {
      // find customer for get store name
      const customer = await this.customerRepo.findFrist({
        where: { cusIdMembersoft: cusId },
      });
      if (!customer) {
        throw new Error('customer not found');
      }
      // set create bill data
      const billCreate: Prisma.BillCreateInput = {
        billId,
        cusId: customer.cusId,
        cusIdMembersoft: cusId,
        cusName: customer.firstName,
        storeName: customer.storeName,
        totalPrice: Number(proPriceTotal),
        billStatus: 'NEW',
        paymentType,
        paymentPeriod,
        shippingAddress: address,
      };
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

  async billVenderActionDelete(query: CreateBillByVenderDto) {
    const { billId, proId } = query;
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      throw new NotFoundException('Not found bill');
    }
    const findBillDetail = await this.billDetailRepo.findFrist({
      where: {
        billId: billId,
        proId: proId,
      },
    });

    if (!findBillDetail) {
      throw new NotFoundException(`Not found bill detail with proId: ${proId}`);
    }

    const deteleBill = await this.billDetailRepo.delete({
      where: { billDetailId: findBillDetail.billDetailId },
    });
    if (!deteleBill)
      throw new Error(
        `Can not delete BillDetail with id ${findBillDetail.billId}`,
      );
    return { status: 'deleted' };
  }

  async billVenderActionCancel(query: CreateBillByVenderDto) {
    const { billId } = query;
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      throw new NotFoundException('Not found bill');
    }
    const cancelBill = await this.billRepo.update({
      data: { billStatus: 'CANCEL' },
      where: { billId: billId },
    });
    if (!cancelBill) {
      throw new NotFoundException(`Can't Cancel Bill: ${billId}`);
    }
    return { status: 'cancel' };
  }
}
