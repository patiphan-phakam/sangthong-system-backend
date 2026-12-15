import { Injectable, Logger } from '@nestjs/common';
import { TransportationLineCustomerRepo } from './TransportationLineCustomer.repo';
import { Prisma } from '@prisma/client';
import * as dayjs from 'dayjs';
import { checkNumberHelper } from 'src/utils/convert-helper';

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

  async findListBillByTptlId(
    tptlId: string,
    query: {
      date: string[];
      deliveryType?: string[];
      take?: string;
      skip?: string;
    },
  ) {
    let deliveryType = ``;
    if (query.deliveryType && query.deliveryType.length > 0) {
      deliveryType = ` and b.delivery_status in (${query.deliveryType.map(
        (item) => {
          return `'${item}'`;
        },
      )})`;
    }
    const where = `
    where
      b.cus_id in (
      select
        cus_id
      from
        transportation_line_customer tlc
      where
        tlc.tptl_id = '${tptlId}')
      and (coalesce(b.bill_date, b.create_at) at time zone 'UTC' at time zone 'Asia/Bangkok')::date between '${dayjs(
        query.date[0],
      )
        .startOf('day')
        .format('YYYY-MM-DD HH:mm:ss')}' and '${dayjs(query.date[1])
      .endOf('day')
      .format('YYYY-MM-DD HH:mm:ss')}' 
      ${deliveryType}`;
    const sql = `select
      b.bill_id ,b.store_name ,b.create_at,b.bill_date,b.cus_id_membersoft,b.delivery_status
    from
      bill b
    ${where}
    order by coalesce(b.bill_date, b.create_at), b.bill_id`;

    // ไม่ส่ง take มา = คืนทั้งหมดเป็น array (ใช้ตอนกด "ยืนยัน" สร้างโครง)
    if (query.take === undefined) {
      return this.transportationLineCustomerRepo.sql(sql);
    }

    const take = Math.min(Math.max(checkNumberHelper(+query.take, 10), 1), 100);
    const skip = Math.max(checkNumberHelper(+query.skip, 0), 0);
    const [data, count] = await Promise.all([
      this.transportationLineCustomerRepo.sql(
        `${sql} limit ${take} offset ${skip}`,
      ),
      this.transportationLineCustomerRepo.sql(
        `select count(*) as total from bill b ${where}`,
      ) as Promise<{ total: bigint }[]>,
    ]);
    return { data, total: Number(count[0]?.total ?? 0) };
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
