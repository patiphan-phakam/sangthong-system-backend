import { Injectable, Logger } from '@nestjs/common';
import { TransportationRouteRepo } from './transportationRoute.repo';
import { Prisma } from '@prisma/client';
import * as dayjs from 'dayjs';
import { CarRepo } from 'src/car/car.repo';

@Injectable()
export class TransportationRouteService {
  constructor(
    private transportationRouteRepo: TransportationRouteRepo,
    private carRepo: CarRepo,
  ) {}

  create(createRoleDto: Prisma.TransportationRouteCreateManyInput) {
    return this.transportationRouteRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationRouteRepo.findMany({
      where: { ...query },
      include: { transportationRouteCarImages: true },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.transportationRouteRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  async findFirst(trId: string) {
    const data = await this.transportationRouteRepo.findFrist({
      where: { trId },
      include: { transportationRouteCarImages: true },
    });
    let findCar = {};
    if (data?.carId) {
      findCar = await this.carRepo.findOne({
        where: { carId: data.carId },
      });
    }

    return { data: { ...data, carDetail: findCar } };
  }

  async findListCheck(query: any, skip: number, take: number) {
    let tptlName;
    if (query.tptlName) {
      tptlName = ` having STRING_AGG(trd.name,' -> 'order by trd.level::int) like '%${query.tptlName.contains}%'`;
    } else {
      tptlName = ``;
    }
    const sql = `SELECT
                  tr.tr_id as "trId",
                  tr.name AS "routeName",
                  tr.create_by as "createBy",
                  tr.update_at as "updateAt",
                  tr.create_at as "createAt",
                  STRING_AGG(trd.name, ' -> ' ORDER BY trd.level::int) AS "detailNames"
                FROM
                  transportation_route tr
                JOIN
                  transportation_route_detail trd ON tr.tr_id = trd.tr_id
                WHERE (tr.create_at at time zone 'UTC' at time zone 'Asia/Bangkok')::date between '${dayjs(
                  query.createdAt.gte,
                ).format('YYYY-MM-DD HH:mm:ss')}' and '${dayjs(
      query.createdAt.lte,
    ).format(
      'YYYY-MM-DD HH:mm:ss',
    )}' GROUP BY tr.tr_id, tr.name,tr.create_by,tr.create_at,tr.update_at ${tptlName} 
                ORDER BY
                  tr.create_at DESC`;

    const sqlCount = `SELECT
          COUNT(DISTINCT tr.tr_id)::int AS "total"
        FROM
          transportation_route tr
        JOIN
          transportation_route_detail trd ON tr.tr_id = trd.tr_id
        WHERE
          (tr.create_at at time zone 'UTC' at time zone 'Asia/Bangkok')::date BETWEEN '${dayjs(
            query.createdAt.gte,
          ).format('YYYY-MM-DD HH:mm:ss')}' AND '${dayjs(
      query.createdAt.lte,
    ).format('YYYY-MM-DD HH:mm:ss')}' ${tptlName};`;
    const data = await this.transportationRouteRepo.sql(sql);
    const total = (await this.transportationRouteRepo.sql(sqlCount)) as {
      total: number;
    }[];
    // const data = await this.transportationRouteDetailRepo.findMany({
    //   where: { ...query },
    //   take: take,
    //   skip: skip,
    //   orderBy: { id: 'asc' },
    // });
    // const result = await this.transportationRouteDetailRepo.findMany({
    //   where: { ...query },
    // });
    // const total = result.length ?? 0;
    return {
      data,
      total: total.length > 0 ? total[0].total : 0,
    };
  }

  async findOptions() {
    const sql = `SELECT
                  tr.tr_id AS "trid",
                  tr.name AS "routeName",
                  tr.create_by AS "createBy",
                  tr.create_at AS "createAt",
                  STRING_AGG(trd.name, ' -> ' ORDER BY trd.level::int) AS "detailnames"
                FROM
                  transportation_route tr
                JOIN
                  transportation_route_detail trd ON tr.tr_id = trd.tr_id 
                GROUP BY
                  tr.tr_id, tr.name, tr.create_by, tr.create_at;`;
    const data = await this.transportationRouteRepo.sql(sql);
    return data;
  }

  async findListFromDriver(query: any, skip: number, take: number) {
    const startDate = dayjs(query.createdAt.gte)
      .locale('th')
      .startOf('day')
      .toISOString();
    const endDate = dayjs(query.createdAt.lte)
      .locale('th')
      .endOf('day')
      .toISOString();

    const sql = `SELECT
                  tr.tr_id AS "trid",
                  tr.name AS "routeName",
                  MAX(tr.car_id) AS "carid",
                  tr.create_by AS "createBy",
                  tr.create_at AS "createAt",
                  MAX(tr.check_user_id) as "checkUserId",
                  MAX(tr.check_user_name) as "checkUserName",
                  MAX(tr.read_user_id) as "readUserId", 
                  MAX(tr.read_user_name) as "readUserName",
                  STRING_AGG(trd.name, ' -> ' ORDER BY trd.level::int) AS "detailnames"   ,
                  MAX(car.car_name) as "carName",
                  MAX(car.car_registration) as "carRegistration",
                  MAX(car.car_model) as "carModel",  
                  MAX(car.car_brand) as "carBrand",  
                  MAX(car.car_mileage) as "carMileage",
                  SUM(fd.total_price) as "totalPrice"
                FROM
                  transportation_route tr
                JOIN
                  transportation_route_detail trd ON tr.tr_id = trd.tr_id 
                  LEFT JOIN car  ON car.car_id = tr.car_id
                  left join (select f.frame_id ,SUM(b.total_price) as total_price from frame_detail f left join  bill b on f.bill_id = b.bill_id  group by frame_id) fd on fd.frame_id = trd.frame_id 
                  WHERE tr.tr_id is not NULL 
                  ${
                    query && query?.createdAt
                      ? `AND tr.create_at BETWEEN '${startDate}' AND '${endDate}'`
                      : ``
                  } GROUP BY  tr.tr_id, tr.name, tr.create_by, tr.create_at OFFSET ${skip} LIMIT ${take};`;
    console.log(sql);
    const sqlCount = `SELECT
              COUNT(DISTINCT tr.tr_id)::int AS "total" FROM
                  transportation_route tr
                JOIN
                  transportation_route_detail trd ON tr.tr_id = trd.tr_id
                   WHERE tr.tr_id is not NULL 
                  ${
                    query && query?.createdAt
                      ? `AND tr.create_at BETWEEN '${startDate}' AND '${endDate}'`
                      : ``
                  }  GROUP BY  tr.tr_id, tr.name, tr.create_by, tr.create_at ;`;
    const data = await this.transportationRouteRepo.sql(sql);
    const count = (await this.transportationRouteRepo.sql(sqlCount)) as {
      total: number;
    }[];
    return { data: data, count: count[0] ? count[0].total : 0 };
  }

  update(trId: string, updateRoleDto: Prisma.TransportationRouteUpdateInput) {
    return this.transportationRouteRepo.update({
      where: { trId },
      data: updateRoleDto,
    });
  }

  updateMany(
    trId: string,
    updateRoleDto: Prisma.TransportationRouteUpdateInput,
  ) {
    return this.transportationRouteRepo.updateMany({
      where: { trId },
      data: updateRoleDto,
    });
  }

  remove(trId: string) {
    return this.transportationRouteRepo.delete({ where: { trId } });
  }
}
