import { Injectable, Logger } from '@nestjs/common';
import { TransportationLineCustomerRepo } from './TransportationLineCustomer.repo';
import { Prisma } from '@prisma/client';
import * as dayjs from 'dayjs';

@Injectable()
export class TransportationLineCustomerService {
  constructor(
    private transportationLineCustomerRepo: TransportationLineCustomerRepo,
  ) {}
  create(createRoleDto: Prisma.TransportationLineCustomerCreateInput) {
    return this.transportationLineCustomerRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationLineCustomerRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      include: { customer: true },
      orderBy: { level: 'asc' },
    });
    const result = await this.transportationLineCustomerRepo.count({
      where: { ...query },
    });
    const total = result;
    return {
      data,
      total,
    };
  }

  findByTransportationLineCustomerId(tptlId: string) {
    return this.transportationLineCustomerRepo.findFrist({
      where: { tptlId },
    });
  }

  findListBillByTptlId(
    tptlId: string,
    query: { date: string[]; deliveryType?: string[] },
  ) {
    let deliveryType = ``;
    if (query.deliveryType && query.deliveryType.length > 0) {
      deliveryType = ` and b.delivery_status in (${query.deliveryType.map(
        (item) => {
          return `'${item}'`;
        },
      )})`;
    }
    const sql = `select
      b.bill_id ,b.store_name ,b.create_at,b.cus_id_membersoft,b.delivery_status
    from
      bill b
    where
      b.cus_id in (
      select
        cus_id
      from
        transportation_line_customer tlc
      where
        tlc.tptl_id = '${tptlId}')
      and (b.create_at at time zone 'UTC' at time zone 'Asia/Bangkok')::date between '${dayjs(
        query.date[0],
      )
        .startOf('day')
        .format('YYYY-MM-DD HH:mm:ss')}' and '${dayjs(query.date[1])
      .endOf('day')
      .format('YYYY-MM-DD HH:mm:ss')}' 
      ${deliveryType}`;
      console.log(sql)
    return this.transportationLineCustomerRepo.sql(sql);
  }

  findListBillByBillId(billId: string) {
    const sql = `select
      b.bill_id ,b.store_name,b.cus_id_membersoft ,b.create_at
    from
      bill b
    where
      b.bill_id LIKE '%${billId}%'`;
    return this.transportationLineCustomerRepo.sql(sql);
  }

  findByCarId(tptlcId: string) {
    return this.transportationLineCustomerRepo.findFrist({
      where: { tptlcId },
    });
  }

  update(
    tptlcId: string,
    updateRoleDto: Prisma.TransportationLineCustomerUpdateInput,
  ) {
    return this.transportationLineCustomerRepo.update({
      where: { tptlcId },
      data: updateRoleDto,
    });
  }
  async setTranspotLine(
    tptlId: string,
    createDto: Prisma.TransportationLineCustomerCreateManyInput,
  ) {
    console.log(tptlId, createDto);
    const deleteTlm = await this.transportationLineCustomerRepo.deleteMany({
      where: { tptlId: tptlId },
    });
    if (deleteTlm) {
      return await this.transportationLineCustomerRepo.createMany({
        data: createDto,
      });
    }
  }
  remove(tptlcId: string) {
    return this.transportationLineCustomerRepo.delete({ where: { tptlcId } });
  }
}
