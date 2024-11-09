import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { BillRepo } from './Bill.repo';
import { Bill, BillPack, Prisma } from '@prisma/client';
import { FilterBillDto } from './dto/filter-bill.dto';
import {
  CreateBillByVenderDto,
  CreateBillByVenderMapperDto,
} from './dto/vender-bill.dto';
import { CustomerRepo } from 'src/customer/customer.repo';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';
import { BillCheckDetailRepo } from 'src/billCheckDetail/BillCheckDetail.repo';
import { BillPackDetailRepo } from 'src/billPackDetail/BillPackDetail.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { TransportationLineCustomerRepo } from 'src/TransportationLineCustomer/TransportationLineCustomer.repo';
import { BillPackImagesRepo } from 'src/billPackImages/BillPackImage.repo';
import { BillCheckImagesRepo } from 'src/billCheckImages/BillCheckImage.repo';
import { BillPackRepo } from 'src/billPack/BillPack.repo';
import { BillCheckRepo } from 'src/billCheck/BillCheck.repo';
import { BillWithdrawRepo } from 'src/billWithdraw/BillWithdraw.repo';
import { FrameRepo } from 'src/frame/frame.repo';
import * as dayjs from 'dayjs';
import { FrameBillImagesRepo } from 'src/frameBillImages/frameBillImages.repo';

@Injectable()
export class BillService {
  constructor(
    private billRepo: BillRepo,
    private billDetailRepo: BillDetailRepo,
    private billCheckRepo: BillCheckRepo,
    private billCheckDetailRepo: BillCheckDetailRepo,
    private billCheckImagesRepo: BillCheckImagesRepo,
    private billPackRepo: BillPackRepo,
    private billPackDetailRepo: BillPackDetailRepo,
    private billPackImagesRepo: BillPackImagesRepo,
    private billWithdrawRepo: BillWithdrawRepo,
    private billWithdrawDetailRepo: BillWithdrawDetailRepo,
    private billLogRepo: BillLogRepo,
    private customerRepo: CustomerRepo,
    private transportationLineCustomerRepo: TransportationLineCustomerRepo,
    private frameRepo: FrameRepo,
    private frameBillImagesRepo: FrameBillImagesRepo,
  ) {}
  create(data: any) {
    const createBill: Prisma.BillCreateInput = {
      cusId: data.cusId,
      storeName: data.storeName,
      totalPrice: data.totalPrice,
      billStatus: data.billStatus,
      paymentType: data.paymentType,
      paymentPeriod: data.paymentPeriod,
      shippingAddress: data.shippingAddress,
      cusIdMembersoft: data.cusIdMembersoft,
      cusName: data.cusName,
    };
    if (!data.billDetail) throw new NotFoundException(`Not found billDetail`);
    const billCreate = this.billRepo.create({
      data: {
        ...createBill,
        billDetail: { createMany: { data: data.billDetail } },
      },
    });
    return billCreate;
  }

  async findAll(query: FilterBillDto, skip: number, take: number) {
    query = query || ({} as any);
    const where: Prisma.BillWhereInput = {
      createdAt: query.date
        ? { gte: new Date(query.date[0]), lte: new Date(query.date[1]) }
        : undefined,
      billId: { contains: query.billId ? query.billId : undefined },
      billStatus: query.billStatus ?? undefined,
      cusId: { contains: query.cusId ?? undefined },
      storeName: { contains: query.storeName ?? undefined },
      deliveryStatus: query.deliveryStatus ?? undefined,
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
  async findByTransportationLine(tptlId: string) {
    const customers = await this.transportationLineCustomerRepo.findMany({
      where: { tptlId: tptlId },
      select: { cusId: true },
    });
    const customerIds = await customers.map((cus) => cus.cusId);
    return this.billRepo.findMany({
      where: { cusId: { in: customerIds } },
    });
  }
  async findByFrameId(frameId: string, take: number, skip: number) {
    const frame = await this.frameRepo.findFrist({
      where: { frameId: frameId },
    });

    const customers = await this.transportationLineCustomerRepo.findMany({
      where: { tptlId: frame.tptlId },
      select: { cusId: true },
    });
    const customerIds = await customers.map((cus) => cus.cusId);
    console.log(dayjs(frame.createdAt).startOf('day').toISOString());
    const data = await this.billRepo.findMany({
      where: {
        cusId: { in: customerIds },
        createdAt: {
          gte: dayjs(frame.createdAt).startOf('day').toISOString(),
          lte: dayjs(frame.createdAt).endOf('day').toISOString(),
        },
      },
      skip,
      take,
    });
    const detailList = await Promise.all(
      data.map(async (bill) => {
        const images = await this.frameBillImagesRepo.findMany({
          where: { billId: bill.billId, frameId: frameId },
        });
        return { ...bill, images: images };
      }),
    );
    const total = await this.billRepo.count({
      where: {
        cusId: { in: customerIds },
        createdAt: {
          gte: dayjs(frame.createdAt).startOf('day').toISOString(),
          lte: dayjs(frame.createdAt).endOf('day').toISOString(),
        },
      },
    });
    return { data: detailList, total };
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

  async vender(query: CreateBillByVenderDto, url: string) {
    const venderMapperDto = (
      dto: CreateBillByVenderDto,
    ): CreateBillByVenderMapperDto => {
      return {
        key: dto.key,
        billId: dto.bi,
        cusId: dto.cus,
        totalPrice: dto.sum,
        remark: dto.rm,
        paymentType: dto.payt,
        paymentPeriod: dto.payl,
        userId: dto.ui,
        proId: dto.pi,
        proName: dto.pn,
        proNum: dto.qty,
        proUnit: dto.un,
        proPrice: dto.pri,
        proPriceTotal: dto.amt,
        action: dto.ac,
        address: dto.ad,
        discount: dto.dc,
        deliveryStatus: dto.de,
        proNumLarge: dto.qty3,
        proUnitLarge: dto.unit3,
      };
    };
    const queryMapper = venderMapperDto(query);
    const { action } = queryMapper;
    const actions = ['add', 'update', 'cancel', 'delete'];
    if (!actions.includes(action))
      throw new BadRequestException('action invalid');
    if (action === 'add') {
      const res = await this.billVenderActionCreate(queryMapper);
      const getBill = await this.billRepo.findFrist({
        where: { billId: queryMapper.billId },
      });
      if (!res) await this.createBillLog(getBill, 'CREATE', 'failed', url);
      await this.createBillLog(getBill, 'CREATE', 'successfully', url);
      return res;
    }
    if (action === 'delete') {
      const getBill = await this.billRepo.findFrist({
        where: { billId: queryMapper.billId },
      });
      const res = await this.billVenderActionDelete(queryMapper);
      if (!res) await this.createBillLog(getBill, 'DELETE', 'failed', url);
      await this.createBillLog(getBill, 'DELETE', 'successfully', url);
      return res;
    }
    if (action === 'cancel') {
      const getBill = await this.billRepo.findFrist({
        where: { billId: queryMapper.billId },
      });
      const res = await this.billVenderActionCancel(queryMapper);
      if (!res) await this.createBillLog(getBill, 'CANCEL', 'failed', url);
      await this.createBillLog(getBill, 'CANCEL', 'successfully', url);
      return res;
    }
    return queryMapper;
  }

  async removeBill(billId: string, url: string) {
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (bill) {
      const billDetail = await this.billDetailRepo.findFrist({
        where: { billId: billId },
      });
      if (billDetail) {
        await this.billDetailRepo.deleteMany({
          where: { billId: billId },
        });
      }

      const billWithdraw = await this.billWithdrawRepo.findFrist({
        where: { billId: billId },
      });
      if (billWithdraw) {
        const billWithdrawDetail = await this.billWithdrawDetailRepo.findFrist({
          where: { billId: billId },
        });
        if (billWithdrawDetail) {
          await this.billWithdrawDetailRepo.deleteMany({
            where: { billId: billWithdraw.billId },
          });
        }
        await this.billWithdrawRepo.deleteMany({
          where: { billId: billId },
        });
      }

      const billCheck = await this.billCheckRepo.findFrist({
        where: { billId: billId },
      });
      if (billCheck) {
        const billCheckDetail = await this.billCheckDetailRepo.findFrist({
          where: { billId: billId },
        });
        if (billCheckDetail) {
          await this.billCheckDetailRepo.deleteMany({
            where: { billId: billId },
          });
        }
        const billCheckImages = await this.billCheckImagesRepo.findFrist({
          where: { billCheckId: billCheck.billCheckId },
        });
        if (billCheckImages) {
          await this.billCheckImagesRepo.deleteMany({
            where: { billCheckId: billCheck.billCheckId },
          });
        }
        await this.billCheckRepo.deleteMany({
          where: { billId: billId },
        });
      }

      const billPack = await this.billPackRepo.findFrist({
        where: { billId: billId },
      });
      if (billPack) {
        const billPackDetail = await this.billPackDetailRepo.findFrist({
          where: { billId: billId },
        });
        if (billPackDetail) {
          await this.billPackDetailRepo.deleteMany({
            where: { billId: billId },
          });
        }
        const billCheckImages = await this.billPackImagesRepo.findFrist({
          where: { billPackId: billPack.billPackId },
        });
        if (billCheckImages) {
          await this.billPackImagesRepo.deleteMany({
            where: { billPackId: billPack.billPackId },
          });
        }
        await this.billPackRepo.deleteMany({
          where: { billId: billId },
        });
      }

      const deleteBill = await this.billRepo.deleteMany({
        where: { billId: billId },
      });
      if (deleteBill)
        await this.createBillLog(bill, 'DELETE', 'successfully', url);
    }
  }

  async billVenderActionCreate(query: CreateBillByVenderMapperDto) {
    const {
      billId,
      cusId,
      proPriceTotal,
      paymentType,
      paymentPeriod,
      address,
      proId,
      discount,
      deliveryStatus,
      proUnit,
    } = query;
    // find bill exist or not!
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      // find customer for get store name
      const customer = await this.customerRepo.findFrist({
        where: { cusIdMembersoft: cusId },
      });
      if (!customer) {
        throw new BadRequestException(`customer not found with id: ${cusId}`);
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
        billCheckStatus: 'NEW',
        billWithdrawStatus: 'NEW',
        billPackingStatus: 'NEW',
        deliveryStatus: deliveryStatus ? deliveryStatus : '',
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
          orderNum: proNumber.toString(),
          proId: query.proId,
          proNo: query.proId,
          proName: query.proName,
          proNum: query.proNum,
          proUnit: query.proUnit.trim(),
          proPrice: query.proPrice.toString(),
          proPriceTotal: proPriceTotal.toString(),
          discount: discount ? discount.toString() : '0',
          proNumLarge: query.proNumLarge.toString(),
          proUnitLarge: query.proUnitLarge.toString(),
        };
        const createBillDetail = await this.billDetailRepo.create({
          data: billDetailCreate,
        });

        if (!createBillDetail) {
          throw new BadRequestException('Create bill detail failed');
        }

        return { status: 'created' };
      }

      throw new BadRequestException('Create bill failed');
    }

    const findBillDetail = await this.billDetailRepo.findFrist({
      where: { billId, proId, proUnit: proUnit.trim() },
    });
    const billCount = await this.billDetailRepo.findFrist({
      where: { billId: billId },
      orderBy: { id: 'desc' },
    });
    const proNumber = billCount ? Number(billCount.orderNum) + 1 : 1;
    if (!findBillDetail) {
      const billDetailCreate: Prisma.BillDetailCreateInput = {
        bill: {
          connect: {
            billId: billId,
          },
        },
        orderNum: proNumber.toString(),
        proId: query.proId,
        proNo: query.proId,
        proName: query.proName,
        proNum: query.proNum,
        proUnit: query.proUnit.trim(),
        proPrice: query.proPrice.toString(),
        proPriceTotal: proPriceTotal.toString(),
        discount: discount ? discount.toString() : '0',
        proNumLarge: query.proNumLarge.toString(),
        proUnitLarge: query.proUnitLarge.toString(),
      };

      const createBillDetail = await this.billDetailRepo.create({
        data: billDetailCreate,
      });

      if (!createBillDetail) {
        throw new BadRequestException('Create bill failed');
      }
    }

    const billProcess = {
      bill: {
        connect: {
          billId: billId,
        },
      },
      orderNum: proNumber.toString(),
      proId: proId,
      proNo: query.proId,
      proName: query.proName,
      proNum: query.proNum,
      proUnit: query.proUnit.trim(),
      proPrice: query.proPrice.toString(),
      proPriceTotal: proPriceTotal.toString(),
      status: 'NEW',
      discount: discount ? discount.toString() : '0',
    };

    const findBillWithdraw = await this.billWithdrawRepo.findFrist({
      where: { billId },
    });
    if (findBillWithdraw) {
      const creatBillWithdrawDetail: Prisma.BillWithdrawDetailCreateInput =
        billProcess;
      await this.billWithdrawDetailRepo.create({
        data: creatBillWithdrawDetail,
      });
    }

    const findBillCheck = await this.billCheckRepo.findFrist({
      where: { billId },
    });
    if (findBillCheck) {
      const creatBillCheckDetail: Prisma.BillCheckDetailCreateInput =
        billProcess;
      await this.billCheckDetailRepo.create({ data: creatBillCheckDetail });
    }

    const findBillPack = await this.billPackRepo.findFrist({
      where: { billId },
    });
    if (findBillPack) {
      const creatBillPackDetail: Prisma.BillPackDetailCreateInput = billProcess;
      await this.billPackDetailRepo.create({ data: creatBillPackDetail });
    }

    return { status: 'created' };
  }

  async billVenderActionDelete(query: CreateBillByVenderMapperDto) {
    const { billId, proId, proUnit } = query;
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      throw new NotFoundException('Not found bill');
    }
    const findBillDetail = await this.billDetailRepo.findFrist({
      where: {
        billId,
        proId,
        proUnit: proUnit.trim(),
      },
    });

    if (!findBillDetail) {
      throw new NotFoundException(`Not found bill detail with proId: ${proId}`);
    }

    const deteleBillDetail = await this.billDetailRepo.delete({
      where: { billDetailId: findBillDetail.billDetailId },
    });
    if (!deteleBillDetail)
      throw new BadRequestException(
        `Can not delete BillDetail with id ${findBillDetail.billId}`,
      );

    const findBillWithdrawDetail = await this.billWithdrawDetailRepo.findFrist({
      where: {
        billId,
        proId,
        proUnit: proUnit.trim(),
      },
    });
    if (findBillWithdrawDetail) {
      await this.billWithdrawDetailRepo.delete({
        where: { bwddId: findBillWithdrawDetail.bwddId },
      });
    }

    const findBillCheckDetail = await this.billCheckDetailRepo.findFrist({
      where: {
        billId,
        proId,
        proUnit: proUnit.trim(),
      },
    });
    if (findBillCheckDetail) {
      await this.billCheckDetailRepo.delete({
        where: { bcdId: findBillCheckDetail.bcdId },
      });
    }

    const findBillPackDetail = await this.billPackDetailRepo.findFrist({
      where: {
        billId: billId,
        proId: proId,
      },
    });
    if (findBillPackDetail) {
      await this.billPackDetailRepo.delete({
        where: { bcdId: findBillPackDetail.bcdId },
      });
    }

    return { status: 'deleted' };
  }

  async billVenderActionCancel(query: CreateBillByVenderMapperDto) {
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

  async createBillLog(bill: Bill, action: string, status: string, url: string) {
    let createLogData: Prisma.BillLogCreateInput = {
      userId: 'vender',
      username: 'vender',
      bill: {
        connect: {
          billId: bill.billId,
        },
      },
      cusId: bill.cusId,
      storeName: bill.storeName,
      action: action,
      detail: `billid:${bill.billId} ${status} | ${url}`,
    };
    return await this.billLogRepo.create({ data: createLogData });
  }
}
