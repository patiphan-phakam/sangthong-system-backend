import { Injectable, Logger } from '@nestjs/common';
import { FrameDetailRepo } from './frameDetail.repo';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
@Injectable()
export class FrameDetailService {
  constructor(
    private readonly prisma: PrismaService,
    private FrameDetailRepo: FrameDetailRepo,
  ) {}
  create(createData: Prisma.FrameDetailCreateInput) {
    return this.FrameDetailRepo.create({ data: createData });
  }

  createMany(
    frameId: string,
    billId: {
      billId: string;
      cusIdMembersoft: string;
    }[],
    userId: string,
  ) {
    return this.FrameDetailRepo.createMany({
      data: billId.map(
        (item: { billId: string; cusIdMembersoft: string }, index: number) => ({
          frameId: frameId,
          billId: item.billId,
          status: 'NEW',
          checkStatus: 'NEW',
          readStatus: 'NEW',
          userId: userId,
          level: index + 1,
          cusIdMembersoft: item.cusIdMembersoft,
        }),
      ),
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.FrameDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.FrameDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  async findByFrameId(frameId: string) {
    const sql = `select
      fd.id,
      fd.frame_id as "frameId" ,
      fd.status as status,
      fd.bill_id as "billId" ,
      b.cus_id_membersoft as "cusIdMembersoft" ,
      b.store_name as "storeName" ,
      b.delivery_status as "deliveryStatus",
      b.number_crates as "numberCrates",
      fd.remark as "remark",
      fd.create_at as "createAt",
      fd.level
      from
      frame_detail fd
      left join bill b on
      b.bill_id = fd.bill_id
      where
      frame_id = '${frameId}'
      order by fd.level`;
    // Logger.debug(sql);
    return await this.prisma.$queryRaw(Prisma.raw(sql));
    // return this.FrameDetailRepo.findMany({ where: { frameId } });
  }

  findByFrameDetailId(fdId: string) {
    return this.FrameDetailRepo.findFrist({ where: { fdId } });
  }

  update(fdId: string, updateRoleDto: Prisma.FrameDetailUpdateInput) {
    return this.FrameDetailRepo.update({
      where: { fdId },
      data: updateRoleDto,
    });
  }

  updateLevel(data: { id: number; level: number }[]) {
    data.map((item: { id: number; level: number }) =>
      this.FrameDetailRepo.updateMany({
        where: {
          id: item.id,
        },
        data: {
          level: item.level,
        },
      }),
    );
    return 'Success';
  }

  async updateListCheck(
    frameId: string,
    cusIdMembersoft: string,
    updateRoleDto: Prisma.FrameDetailUpdateInput,
  ) {
    const { rowpri, rowsec, rowFive, rowFour, rowThree, readStatus, remark } =
      updateRoleDto;
    let readstatus = '';
    if (readStatus !== undefined) {
      readstatus = `, read_status = '${readStatus}'`;
    }
    let remarkUpdate = '';
    if (remark !== undefined) {
      remarkUpdate = `, remark = '${remark}'`;
    }
    const sql = `
              UPDATE frame_detail
              SET
                rowpri = ${rowpri !== undefined ? `'${rowpri}'` : 'NULL'},
                rowsec = ${rowsec !== undefined ? `'${rowsec}'` : 'NULL'},
                row_five = ${rowFive !== undefined ? `'${rowFive}'` : 'NULL'},
                row_four = ${rowFour !== undefined ? `'${rowFour}'` : 'NULL'},
                row_three = ${rowThree !== undefined ? `'${rowThree}'` : 'NULL'}
                ${readstatus}
                ${remarkUpdate}
              FROM bill
              WHERE
                frame_detail.bill_id = bill.bill_id
                AND bill.cus_id_membersoft = '${cusIdMembersoft}'
                AND frame_detail.frame_id = '${frameId}';
            `;
    return await this.FrameDetailRepo.sql(sql);
  }

  async updateReadCheck(
    frameId: string,
    cusIdMembersoft: string,
    updateRoleDto: Prisma.FrameDetailUpdateInput,
  ) {
    const { readStatus } =
      updateRoleDto;
    let readstatus = '';
    if (readStatus !== undefined) {
      readstatus = `read_status = '${readStatus}'`;
    }
    const sql = `
              UPDATE frame_detail
              SET
                ${readstatus}
              FROM bill
              WHERE
                frame_detail.bill_id = bill.bill_id
                AND bill.cus_id_membersoft = '${cusIdMembersoft}'
                AND frame_detail.frame_id = '${frameId}';
            `;
    return await this.FrameDetailRepo.sql(sql);
  }

  remove(fdId: string) {
    return this.FrameDetailRepo.delete({ where: { fdId } });
  }
}
