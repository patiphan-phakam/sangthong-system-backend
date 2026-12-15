import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { BillRepo } from './Bill.repo';
import { Bill, BillPack, Prisma, ProductUnit } from '@prisma/client';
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
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { IUnitResult } from 'src/types/unit.type';
import { BillUnitDetailRepo } from 'src/billUnitDetail/BillUnitDetail.repo';
import { StockSyncService } from 'src/stockSync/stock-sync.service';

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
    private productUnitRepo: ProductUnitRepo,
    private billUnitDetailRepo: BillUnitDetailRepo,
    private stockSync: StockSyncService,
  ) {}
  async create(data: any) {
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
    return await billCreate;
  }

  async findAll(query: FilterBillDto, skip: number, take: number) {
    query = query || ({} as any);
    const where: Prisma.BillWhereInput = {
      billDate: query.startDate
        ? { gte: new Date(query.startDate), lte: new Date(query.endDate) }
        : undefined,
      createdAt:
        query.date && query.date[0] && query.date[1]
          ? { gte: new Date(query.date[0]), lte: new Date(query.date[1]) }
          : undefined,
      billId: { contains: query.billId ? query.billId : undefined },
      billStatus: query.billStatus ?? undefined,
      cusId: { contains: query.cusId ?? undefined },
      storeName: { contains: query.storeName ?? undefined },
      deliveryStatus: query.deliveryStatus ?? undefined,
      cusIdMembersoft: { contains: query.cusIdMembersoft ?? undefined },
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
      orderBy: [{ createdAt: 'desc' }, { billId: 'desc' }],
    });
    const total = await this.billRepo.count({ where });
    return {
      data,
      total,
    };
  }

  async findBillMobileAll(query: FilterBillDto) {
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
      cusIdMembersoft: { contains: query.cusIdMembersoft ?? undefined },
    };
    const data = await this.billRepo.findMany({
      where,
      include: {
        billDetail: {
          orderBy: { id: 'asc' },
        },
      },
      orderBy: { id: 'asc' },
    });
    const total = await this.billRepo.count({ where });
    return {
      data,
      total,
    };
  }

  async import(createRoleDto: Prisma.BillCreateManyInput) {
    return await this.billRepo.createMany({ data: createRoleDto });
  }

  async findByBillId(billId: string) {
    return await this.billRepo.findFrist({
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
    // console.log(dayjs(frame.createdAt).startOf('day').toISOString());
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

  async update(billId: string, updateRoleDto: Prisma.BillUpdateInput) {
    const res = await this.billRepo.update({
      where: { billId },
      data: updateRoleDto,
    });
    // เปลี่ยนสถานะบิล (เช่นยกเลิกจากหน้า admin) → ให้ inventory คืน/ตัดสต๊อกตามสภาพใหม่
    if (updateRoleDto && 'billStatus' in updateRoleDto) this.stockSync.touch(billId, 'core');
    return res;
  }

  async remove(billId: string) {
    return await this.billRepo.delete({ where: { billId } });
  }

  // ecommerce ยิงเข้ามา → ทำตาม action แล้วส่งสภาพบิลล่าสุดให้ inventory ตัด/คืนสต๊อก (ปิดอยู่ถ้าไม่ตั้ง INVENTORY_URL)
  async vender(query: CreateBillByVenderMapperDto, url: string) {
    const res = await this.venderAction(query, url);
    if (query.action !== 'updateTotal') this.stockSync.touch(query.billId);
    return res;
  }

  private async venderAction(query: CreateBillByVenderMapperDto, url: string) {
    const { action } = query;
    const actions = [
      'add',
      'edit',
      'cancel',
      'delete',
      'deleteitem',
      'updateTotal',
    ];
    if (!actions.includes(action))
      throw new BadRequestException('action invalid');
    if (action === 'add') {
      const res = await this.billVenderActionCreate(query);
      const getBill = await this.billRepo.findFrist({
        where: { billId: query.billId },
      });
      if (!res) await this.createBillLog(getBill, 'CREATE', 'failed', url);
      await this.createBillLog(getBill, 'CREATE', 'successfully', url);
      return res;
    }
    if (action === 'delete') {
      // const getBill = await this.billRepo.findFrist({
      //   where: { billId: query.billId },
      // });
      const res = await this.billVenderActionDelete(query);
      // if (!res) await this.createBillLog(getBill, 'DELETE', 'failed', url);
      // await this.createBillLog(getBill, 'DELETE', 'successfully', url);
      return res;
    }
    if (action === 'updateTotal') {
      const getBill = await this.billRepo.findFrist({
        where: { billId: query.billId },
      });
      const res = await this.billVenderActionUpdateTotal(query);
      if (!res)
        await this.createBillLog(getBill, 'UPDATE-TOTAL', 'failed', url);
      await this.createBillLog(getBill, 'UPDATE-TOTAL', 'successfully', url);
      return res;
    }
    if (action === 'deleteitem') {
      const getBill = await this.billRepo.findFrist({
        where: { billId: query.billId },
      });
      const res = await this.billVenderActionDeleteDetail(query);
      if (!res) await this.createBillLog(getBill, 'DELETEITEM', 'failed', url);
      await this.createBillLog(getBill, 'DELETEITEM', 'successfully', url);
      return res;
    }
    if (action === 'edit') {
      const getBill = await this.billRepo.findFrist({
        where: { billId: query.billId },
      });
      const res = await this.billVenderActionEditDetail(query);
      if (!res) await this.createBillLog(getBill, 'EDIT', 'failed', url);
      await this.createBillLog(getBill, 'EDIT', 'successfully', url);
      return res;
    }
    if (action === 'cancel') {
      const getBill = await this.billRepo.findFrist({
        where: { billId: query.billId },
      });
      const res = await this.billVenderActionCancel(query);
      if (!res) await this.createBillLog(getBill, 'CANCEL', 'failed', url);
      await this.createBillLog(getBill, 'CANCEL', 'successfully', url);
      return res;
    }
    return query;
  }

  async removeBill(billId: string, url: string) {
    const res = await this.removeBillAction(billId, url);
    this.stockSync.touch(billId, 'core');
    return res;
  }

  private async removeBillAction(billId: string, url: string) {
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

      return await this.billRepo.delete({
        where: { billId: billId },
      });
      // if (deleteBill)
      //   await this.createBillLog(bill, 'DELETE', 'successfully', url);
    }
    throw new BadRequestException('Not found bill');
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
      totalPrice,
      remark,
      proUuid,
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
        totalPrice: Number(totalPrice),
        billStatus: 'NEW',
        billCheckStatus: 'NEW',
        billWithdrawStatus: 'NEW',
        billPackingStatus: 'NEW',
        deliveryStatus: deliveryStatus ? deliveryStatus : '',
        paymentType,
        paymentPeriod,
        shippingAddress: address,
        remark: remark,
      };
      // create bill
      const createBill = await this.billRepo.create({ data: billCreate });

      // // if create bill is successful
      if (createBill) {
        const billDetailCheck = await this.billDetailRepo.count({
          where: { billId: billId },
        });
        const proNumLargeCheck = await this.calProNumLarge(
          query.proId,
          query.proUnit.trim(),
          query.proNum,
          Number(query.proNumLarge),
        );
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
          proUuid: query.proUuid ? query.proUuid.toString() : '',
          proNumLargeCheck: proNumLargeCheck,
        };
        const createBillDetail = await this.billDetailRepo.create({
          data: billDetailCreate,
        });

        if (!createBillDetail) {
          throw new BadRequestException('Create bill detail failed');
        }

        const calUnitProduct = await this.calBillUnitDetail(
          query.proId,
          query.proUnit.trim(),
          query.proNum,
        );

        if (calUnitProduct && calUnitProduct.length > 0) {
          const createProductUnit = calUnitProduct.map((item: IUnitResult) => ({
            billId: billId,
            proNo: proId,
            proUuid: proUuid,
            unit: item.unitName,
            orderUnit: item.orderUnit,
            num: item.num,
          }));
          await this.billUnitDetailRepo.createMany({ data: createProductUnit });
        }

        return { status: 'created' };
      }

      throw new BadRequestException('Create bill failed');
    }

    const findBillDetail = await this.billDetailRepo.findFrist({
      where: { billId, proUuid },
    });
    const billCount = await this.billDetailRepo.findFrist({
      where: { billId: billId },
      orderBy: { id: 'desc' },
    });
    const proNumLargeCheck = await this.calProNumLarge(
      query.proId,
      query.proUnit.trim(),
      query.proNum,
      Number(query.proNumLarge),
    );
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
        proUuid: query.proUuid ? query.proUuid.toString() : '',
        proNumLargeCheck: proNumLargeCheck,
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
      proNumLarge: query.proNumLarge.toString(),
      proUnitLarge: query.proUnitLarge.toString(),
      proUuid: query.proUuid ? query.proUuid.toString() : '',
      proNumLargeCheck: proNumLargeCheck,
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

    const calUnitProduct = await this.calBillUnitDetail(
      query.proId,
      query.proUnit.trim(),
      query.proNum,
    );

    if (calUnitProduct && calUnitProduct.length > 0) {
      const createProductUnit = calUnitProduct.map((item: IUnitResult) => ({
        billId: billId,
        proNo: proId,
        proUuid: proUuid,
        unit: item.unitName,
        orderUnit: item.orderUnit,
        num: item.num,
      }));
      await this.billUnitDetailRepo.createMany({ data: createProductUnit });
    }

    return { status: 'created' };
  }

  async billVenderActionDelete(query: CreateBillByVenderMapperDto) {
    const { billId } = query;
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      throw new BadRequestException('Not found bill');
    }
    const findBillDetail = await this.billDetailRepo.findMany({
      where: {
        billId,
      },
    });
    if (findBillDetail.length > 0) {
      await this.billDetailRepo.deleteMany({
        where: {
          billDetailId: {
            in: findBillDetail.map((x) => x.billDetailId),
          },
        },
      });
    }

    const findBillWithdrawDetail = await this.billWithdrawDetailRepo.findMany({
      where: {
        billId,
      },
    });
    if (findBillWithdrawDetail.length > 0) {
      await this.billWithdrawDetailRepo.deleteMany({
        where: {
          bwddId: {
            in: findBillWithdrawDetail.map((x) => x.bwddId),
          },
        },
      });
    }

    const findBillWithdraw = await this.billWithdrawRepo.findFrist({
      where: {
        billId,
      },
    });
    if (findBillWithdraw) {
      await this.billWithdrawRepo.delete({
        where: { billWithdrawId: findBillWithdraw.billWithdrawId },
      });
    }

    const findBillCheckDetail = await this.billCheckDetailRepo.findMany({
      where: {
        billId,
      },
    });
    if (findBillCheckDetail.length > 0) {
      await this.billCheckDetailRepo.deleteMany({
        where: {
          bcdId: {
            in: findBillCheckDetail.map((x) => x.bcdId),
          },
        },
      });
    }

    const findBillCheck = await this.billCheckRepo.findFrist({
      where: {
        billId,
      },
    });
    if (findBillCheck) {
      await this.billCheckRepo.delete({
        where: { billCheckId: findBillCheck.billCheckId },
      });
    }

    const findBillPackDetail = await this.billPackDetailRepo.findMany({
      where: {
        billId: billId,
      },
    });
    if (findBillPackDetail.length > 0) {
      await this.billPackDetailRepo.deleteMany({
        where: {
          bcdId: {
            in: findBillPackDetail.map((x) => x.bcdId),
          },
        },
      });
    }

    const findBillPack = await this.billPackRepo.findFrist({
      where: {
        billId: billId,
      },
    });
    if (findBillPack) {
      await this.billPackRepo.delete({
        where: { billPackId: findBillPack.billPackId },
      });
    }
    const findBillLogs = await this.billLogRepo.findMany({
      where: { billId: billId },
    });
    if (findBillLogs.length > 0) {
      const ids = findBillLogs.map((x) => x.billLogId);
      await this.billLogRepo.deleteMany({
        where: {
          billLogId: { in: ids },
        },
      });
    }

    return await this.billRepo.delete({ where: { billId: billId } });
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

  async billVenderActionDeleteDetail(query: CreateBillByVenderMapperDto) {
    const { billId, proId, proUnit, totalPrice, proUuid } = query;
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      throw new BadRequestException('Not found bill');
    }
    const findBillDetail = await this.billDetailRepo.findMany({
      where: {
        billId,
        // proId,
        // proUnit,
        proUuid,
      },
    });

    if (findBillDetail.length > 0) {
      await this.billDetailRepo.deleteMany({
        where: {
          billDetailId: {
            in: findBillDetail.map((x) => x.billDetailId),
          },
        },
      });
    }

    const findBillWithdrawDetail = await this.billWithdrawDetailRepo.findMany({
      where: {
        billId,
        // proId,
        // proUnit,
        proUuid,
      },
    });
    if (findBillWithdrawDetail.length > 0) {
      await this.billWithdrawDetailRepo.deleteMany({
        where: {
          bwddId: {
            in: findBillWithdrawDetail.map((x) => x.bwddId),
          },
        },
      });
    }

    const findBillCheckDetail = await this.billCheckDetailRepo.findMany({
      where: {
        billId,
        // proId,
        // proUnit,
        proUuid,
      },
    });
    if (findBillCheckDetail.length > 0) {
      await this.billCheckDetailRepo.deleteMany({
        where: {
          bcdId: {
            in: findBillCheckDetail.map((x) => x.bcdId),
          },
        },
      });
    }

    const findBillPackDetail = await this.billPackDetailRepo.findMany({
      where: {
        billId,
        // proId,
        // proUnit,
        proUuid,
      },
    });
    if (findBillPackDetail.length > 0) {
      await this.billPackDetailRepo.deleteMany({
        where: {
          bcdId: {
            in: findBillPackDetail.map((x) => x.bcdId),
          },
        },
      });
    }

    return await this.billRepo.update({
      where: { billId },
      data: {
        totalPrice: Number(totalPrice),
      },
    });
  }

  async billVenderActionEditDetail(query: CreateBillByVenderMapperDto) {
    const {
      billId,
      proId,
      proName,
      proUnit,
      totalPrice,
      proNum,
      proPrice,
      proPriceTotal,
      discount,
      proUuid,
      proNumLarge,
      proUnitLarge,
      proNumLargeCheck,
    } = query;
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      throw new BadRequestException('Not found bill');
    }

    const findBillDetail = await this.billDetailRepo.findFrist({
      where: {
        billId,
        // proId,
        proUuid,
      },
    });
    const functionProNumLargeCheck = await this.calProNumLarge(
      query.proId,
      query.proUnit.trim(),
      query.proNum,
      Number(query.proNumLarge),
    );
    if (findBillDetail) {
      await this.billDetailRepo.update({
        where: {
          billDetailId: findBillDetail.billDetailId,
        },
        data: {
          proNum: proNum ?? findBillDetail.proNum,
          proUnit: proUnit ?? findBillDetail.proUnit,
          proPrice: proPrice ? proPrice.toString() : findBillDetail.proPrice,
          proPriceTotal: proPriceTotal
            ? proPriceTotal.toString()
            : findBillDetail.proPriceTotal,
          discount: discount ?? findBillDetail.discount,
          proNumLargeCheck: functionProNumLargeCheck,
          proNumLarge: proNumLarge ?? findBillDetail.proNumLarge,
          proUnitLarge: proUnitLarge ?? findBillDetail.proUnitLarge,
          proId: proId ?? findBillDetail.proId,
          proName: proName ?? findBillDetail.proName,
          proNo: proId ?? findBillDetail.proId,
        },
      });
    }

    const findBillWithdrawDetail = await this.billWithdrawDetailRepo.findFrist({
      where: {
        billId,
        // proId,
        proUuid,
      },
    });
    if (findBillWithdrawDetail) {
      await this.billWithdrawDetailRepo.update({
        where: {
          bwddId: findBillWithdrawDetail.bwddId,
        },
        data: {
          proNum: proNum ?? findBillWithdrawDetail.proNum,
          proUnit: proUnit ?? findBillWithdrawDetail.proUnit,
          proPrice: proPrice
            ? proPrice.toString()
            : findBillWithdrawDetail.proPrice,
          proPriceTotal: proPriceTotal
            ? proPriceTotal.toString()
            : findBillWithdrawDetail.proPriceTotal,
          discount: discount ?? findBillWithdrawDetail.discount,
          proNumLargeCheck: functionProNumLargeCheck,
          proNumLarge: proNumLarge ?? findBillDetail.proNumLarge,
          proUnitLarge: proUnitLarge ?? findBillDetail.proUnitLarge,
          proId: proId ?? findBillDetail.proId,
          proName: proName ?? findBillDetail.proName,
          proNo: proId ?? findBillDetail.proId,
        },
      });
    }

    const findBillCheckDetail = await this.billCheckDetailRepo.findFrist({
      where: {
        billId,
        // proId,
        proUuid,
      },
    });
    if (findBillCheckDetail) {
      await this.billCheckDetailRepo.update({
        where: {
          bcdId: findBillCheckDetail.bcdId,
        },
        data: {
          proNum: proNum ?? findBillCheckDetail.proNum,
          proUnit: proUnit ?? findBillCheckDetail.proUnit,
          proPrice: proPrice
            ? proPrice.toString()
            : findBillCheckDetail.proPrice,
          proPriceTotal: proPriceTotal
            ? proPriceTotal.toString()
            : findBillCheckDetail.proPriceTotal,
          discount: discount ?? findBillCheckDetail.discount,
          proNumLargeCheck: functionProNumLargeCheck,
          proNumLarge: proNumLarge ?? findBillDetail.proNumLarge,
          proUnitLarge: proUnitLarge ?? findBillDetail.proUnitLarge,
          proId: proId ?? findBillDetail.proId,
          proName: proName ?? findBillDetail.proName,
          proNo: proId ?? findBillDetail.proId,
        },
      });
    }

    const findBillPackDetail = await this.billPackDetailRepo.findFrist({
      where: {
        billId,
        // proId,
        proUuid,
      },
    });
    if (findBillPackDetail) {
      await this.billPackDetailRepo.update({
        where: {
          bcdId: findBillPackDetail.bcdId,
        },
        data: {
          proNum: proNum ?? findBillPackDetail.proNum,
          proUnit: proUnit ?? findBillPackDetail.proUnit,
          proPrice: proPrice
            ? proPrice.toString()
            : findBillPackDetail.proPrice,
          proPriceTotal: proPriceTotal
            ? proPriceTotal.toString()
            : findBillPackDetail.proPriceTotal,
          discount: discount ?? findBillPackDetail.discount,
          proNumLargeCheck: functionProNumLargeCheck,
          proNumLarge: proNumLarge ?? findBillDetail.proNumLarge,
          proUnitLarge: proUnitLarge ?? findBillDetail.proUnitLarge,
          proId: proId ?? findBillDetail.proId,
          proName: proName ?? findBillDetail.proName,
          proNo: proId ?? findBillDetail.proId,
        },
      });
    }

    const calUnitProduct = await this.calBillUnitDetail(
      query.proId,
      query.proUnit.trim(),
      query.proNum,
    );

    if (calUnitProduct && calUnitProduct.length > 0) {
      const createProductUnit = calUnitProduct.map((item: IUnitResult) => ({
        billId: billId,
        proNo: proId,
        proUuid: proUuid,
        unit: item.unitName,
        orderUnit: item.orderUnit,
        num: item.num,
      }));
      // await this.billUnitDetailRepo.createMany({ data: createProductUnit });
      if (createProductUnit.length > 0) {
        await this.billUnitDetailRepo.deleteMany({
          where: { billId: billId, proNo: proId, proUuid: proUuid },
        });
        await this.billUnitDetailRepo.createMany({ data: createProductUnit });
      }
    }

    return await this.billRepo.update({
      where: { billId },
      data: {
        totalPrice: Number(totalPrice),
      },
    });
  }

  async billVenderActionUpdateTotal(query: CreateBillByVenderMapperDto) {
    const { billId, totalPrice, billDate, cusId, remark, storeName } = query;
    const bill = await this.billRepo.findFrist({ where: { billId: billId } });
    if (!bill) {
      throw new BadRequestException('Not found bill');
    }
    if (!totalPrice) {
      throw new BadRequestException('Not found totalPrice');
    }

    const findStore = await this.customerRepo.findFrist({
      where: { cusIdMembersoft: cusId },
    });
    // if (findStore && storeName) {
    if (findStore) {
      await this.billRepo.update({
        where: { billId },
        data: {
          cusIdMembersoft: cusId,
          storeName: findStore.storeName,
        },
      });
    }
    return await this.billRepo.update({
      where: { billId },
      data: {
        totalPrice: Number(totalPrice),
        billDate: billDate ? dayjs(billDate).toDate() : bill.billDate,
        cusIdMembersoft: cusId ? cusId : bill.cusIdMembersoft,
        remark: remark ? remark : bill.remark,
      },
    });
  }

  async calProNumLarge(
    proId: string,
    unitName: string,
    proNum: number,
    proNumLarge: number,
  ): Promise<string | null> {
    const getProUnit = await this.productUnitRepo.findFrist({
      where: { proId: proId, unitName: unitName },
    });
    if (!getProUnit) {
      return null;
    }
    const extraNum = Number(proNum) * Number(getProUnit.unitNum);
    const proNumLargeCheck = extraNum / proNumLarge;
    if (proNumLargeCheck <= 0) {
      return null;
    }
    if (proNumLarge === 0) {
      return '0';
    }
    const calResult = (extraNum / proNumLarge).toFixed(2).toString();
    if (isNaN(Number(calResult))) {
      return '0';
    }
    return calResult;
  }

  async calBillUnitDetail(
    proId: string,
    unitName: string,
    proNum: number,
  ): Promise<IUnitResult[] | null> {
    if (!proNum || !unitName) {
      return null;
    }
    const getProUnitWithProId = await this.productUnitRepo.findMany({
      where: { proId },
    });
    const proNumInt =
      typeof proNum === 'string' ? parseInt(proNum, 10) : proNum;
    getProUnitWithProId.sort((a, b) => a.orderUnit - b.orderUnit);

    const inputUnit = getProUnitWithProId.find(
      (unit) => unit.unitName === unitName,
    );

    if (!inputUnit) {
      throw new Error('Input unit not found in the units list');
    }

    const result: IUnitResult[] = getProUnitWithProId.map((unit) => ({
      id: unit.id,
      unitId: unit.unitId,
      proId: unit.proId,
      unitName: unit.unitName,
      orderUnit: unit.orderUnit,
      num: 0,
    }));

    let totalInSmallestUnit = proNumInt;
    if (inputUnit.orderUnit !== 1) {
      totalInSmallestUnit = proNumInt * inputUnit.unitNum;
    }
    for (let i = getProUnitWithProId.length - 1; i >= 0; i--) {
      const currentUnit = getProUnitWithProId[i];
      if (i === 0) {
        result[i].num = totalInSmallestUnit;
      } else {
        result[i].num = Math.floor(totalInSmallestUnit / currentUnit.unitNum);
        totalInSmallestUnit -= result[i].num * currentUnit.unitNum;
      }
    }

    return result;
  }

  async updateMany(updateRoleDto: Prisma.BillUpdateManyArgs[]) {
    return Promise.all(
      updateRoleDto.map((item) => this.billRepo.updateMany(item)),
    );
  }
}
