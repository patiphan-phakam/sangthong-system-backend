import { Injectable, Logger } from '@nestjs/common';
import { TransportationRouteDetailRepo } from './transportationRouteDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationRouteDetailService {
  constructor(
    private transportationRouteDetailRepo: TransportationRouteDetailRepo,
  ) {}

  create(createRoleDto: Prisma.TransportationRouteDetailCreateManyInput) {
    return this.transportationRouteDetailRepo.create({
      data: createRoleDto,
    });
  }

  createMany(createRoleDto: Prisma.TransportationRouteDetailCreateManyInput[]) {
    return this.transportationRouteDetailRepo.createMany({
      data: createRoleDto.map((item) => ({
        frameId: item.frameId,
        trId: item.trId,
        tptlId: item.tptlId,
        name: item.name,
        level: item.level,
      })),
      skipDuplicates: false,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationRouteDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.transportationRouteDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  async findListCheckDetailById(
    id: string,
    skip: number,
    take: number,
    checkType,
  ) {
    let checkTypeForlimit = '';
    // check ว่าดึงจากของหน้า check หรือหน้า read เพราะว่าหน้า read ดึงข้อมูลมาทั้งหมด
    if (checkType !== 'readcheck') {
      checkTypeForlimit = `limit ${skip} offset ${take}`;
    }

    // const sql = `select
    //               fd.frame_id as "fdFrameId",
    //               fd.bill_id as "fdBillId",
    //               b.cus_id_membersoft as "cusIdMembersoft",
    //               b.store_name as "storeName",
    //               b.number_crates as "numberCrates",
    //               b.total_price as "totalPrice",
    //               fd.read_status  as "readStatus",
    //               fd.rowpri,
    //               fd.rowsec
    //             from
    //               transportation_route_detail trd
    //             left join transportation_line tl on
    //               tl.tptl_id = trd.tptl_id
    //             left join frame_detail fd on
    //               fd.frame_id = trd.frame_id
    //             left join bill b on
    //               b.bill_id = fd.bill_id
    //             where
    //               trd.tr_id = '${id}'
    //             order by
    //               trd.level::int asc,
    //               tl."level"::int asc `;

    // const sqlCount = `select
    //                 count(*)::int
    //               from
    //                 transportation_route_detail trd
    //               left join transportation_line tl on
    //                 tl.tptl_id = trd.tptl_id
    //               left join frame_detail fd on
    //                 fd.frame_id = trd.frame_id
    //               left join bill b on
    //                 b.bill_id = fd.bill_id
    //               where
    //                 trd.tr_id = '${id}'`;

    // const sql = ` select
    //               fd.frame_id as "fdFrameId",
    //               fd.bill_id as "fdBillId",
    //               b.cus_id_membersoft as "cusIdMembersoft",
    //               b.cus_name as "cusName",
    //               b.store_name as "storeName",
    //               b.number_crates as "numberCrates",
    //               b.total_price as "totalPrice",
    //               fd.read_status  as "readStatus",
    //               fd.rowpri,
    //               fd.rowsec
    //             from
    //               frame_detail fd
    //               left join transportation_route_detail trd on fd.frame_id = trd.frame_id
    //               left join bill b on fd.bill_id = b.bill_id
    //               left join transportation_line_customer tlc on b.cus_id = tlc.cus_id
    //      		where
    //               trd.tr_id = '${id}'
    //               order by trd."level"::int asc,tlc."level"::int asc `;

    const sql = `select
                    fd.frame_id as "fdFrameId",
                    b.cus_id_membersoft as "cusIdMembersoft",
                    b.cus_name as "cusName",
                    b.store_name as "storeName",
                    sum(b.number_crates::numeric) as "numberCrates",
                    sum(b.total_price::numeric) as "totalPrice",
                    fd.read_status as "readStatus",
                    fd.rowpri as "rowpri",
                    fd.rowsec as "rowsec",
                    fd.row_five as "rowFive",
                    fd.row_four as "rowFour",
                    fd.row_three as "rowThree",
	                  Min(fd."level") as "frameLevel"
                  from
                    frame_detail fd
                  left join transportation_route_detail trd on
                    fd.frame_id = trd.frame_id
                  left join bill b on
                    fd.bill_id = b.bill_id
                  left join transportation_line_customer tlc on
                    b.cus_id = tlc.cus_id
                  where
                    trd.tr_id = '${id}'
                  group by 
                    fd.frame_id,
                    b.cus_id_membersoft ,
                    b.cus_name ,
                    b.store_name ,
                    fd.read_status,
                    trd."level"::int,
                    tlc."level"::int,
                    fd.rowpri,
                    fd.rowsec ,
                    fd.row_five,
                    fd.row_four,
                    fd.row_three
                  order by
                    trd."level"::int asc,
                    tlc."level"::int asc,
		                "frameLevel" asc`;

    const sqlCount = `select
                    count(*)::int
                  from
                  frame_detail fd 
                  left join transportation_route_detail trd on fd.frame_id = trd.frame_id 
                  left join bill b on fd.bill_id = b.bill_id  
                  left join transportation_line_customer tlc on b.cus_id = tlc.cus_id 
         		where
                  trd.tr_id = '${id}'`;

    const data = await this.transportationRouteDetailRepo.sql(sql);
    const total = await this.transportationRouteDetailRepo.sql(sqlCount);

    return {
      data,
      total,
    };
  }

  async findCusByMembersoft(cusIdMembersoft: string, frameId: string) {
    const sql = `select
                b.cus_id_membersoft as "cusIdMembersoft",
                b.bill_id as "billId",
                b.cus_name as "cusName",
                b.number_crates as "numberCrates",
                b.store_name as "storeName"
              from
                  frame_detail fd
              join bill b on
                  fd.bill_id = b.bill_id
              where
                  b.cus_id_membersoft = '${cusIdMembersoft}'
              and fd.frame_id = '${frameId}';`;
    return await this.transportationRouteDetailRepo.sql(sql);
  }

  async findStoreListCheckDetailById(id: string) {
    const sql = `select  
                summary.cus_id_membersoft as "cusIdMembersoft",
                MAX(summary.cus_name) as "cusName",
                MAX(summary.store_name) as "storeName",
                SUM(summary.number_crates::float) as "numberCrates", 
                SUM(summary.total_price) as "totalPrice",
                MAX( summary.trd_level) as trdlevel ,              
                MAX( summary.tlc_level) as tlclevel  ,
                MAX( summary.frame_id) as "fdFrameId",
                MAX( summary.remark) as "fdRemark" ,  
                MAX( summary.latitude) as "latitude" , 
                 MAX( summary.longitude) as "longitude" 
                from 
                (select fd.frame_id ,b.cus_id_membersoft, b.cus_name, b.store_name, b.number_crates , b.total_price,trd."level"::int as trd_level ,tlc."level"::int as tlc_level ,fd.remark ,c.latitude ,c.longitude from
                frame_detail fd 
                left join transportation_route_detail trd on fd.frame_id = trd.frame_id 
                left join bill b on fd.bill_id = b.bill_id  
                left join transportation_line_customer tlc on b.cus_id = tlc.cus_id 
                left join customer c on b.cus_id = c.cus_id 
                where trd.tr_id = '${id}'
                order by trd."level"::int asc,tlc."level"::int asc ) summary GROUP BY summary.cus_id_membersoft order by trdlevel,tlclevel`;

    const data = (await this.transportationRouteDetailRepo.sql(sql)) as any;
    Logger.debug(data.length);
    return data;
  }

  update(
    trdId: string,
    updateRoleDto: Prisma.TransportationRouteDetailUpdateInput,
  ) {
    return this.transportationRouteDetailRepo.updateMany({
      where: { trdId },
      data: updateRoleDto,
    });
  }

  remove(trdId: string) {
    return this.transportationRouteDetailRepo.delete({ where: { trdId } });
  }
}
