import { BadRequestException, Controller, Get, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from 'src/auth/auth.guard';
import { PrismaService } from 'src/prisma/prisma.service';

// ข้อมูลดิบให้ service fleet (ระบบรถ) ดึงไปเก็บ/คำนวณ — อ่านอย่างเดียว (เพิ่ม 2026-12-15, VAL-0009)
// GET /api/report/fleet-feed?part=cars|activities|refuels|mileage|trips[&since=ISO][&from=YYYY-MM-DD&to=YYYY-MM-DD]
//  - cars: รถทั้งหมด · activities: รายการบำรุงเดิม (car_activity) + บันทึก (car_activity_log)
//  - refuels: เติมน้ำมันจากหน้าคนขับ (driver_car_refuel) ตั้งแต่ since · mileage: ไมล์จากขึ้นรถ (transportation_route) + ออก/กลับของคนขับ ตั้งแต่ since
//  - trips: งานคนขับ (driver) ในช่วงวัน — รถ คนขับ ไมล์ออก/กลับ ยอดบิลในเที่ยว (totalPrice) สายที่ไป (lines จาก transportation_route_detail) — ใช้รายงานระยะทาง เบี้ยเลี้ยง/เบี้ยกลับเร็ว ตารางขนส่ง
const iso = (v: any, def: Date) => {
  if (v === undefined || v === '') return def;
  const d = new Date(String(v));
  if (isNaN(d.getTime())) throw new BadRequestException('since ไม่ถูกต้อง');
  return d;
};
const day = (v: any, field: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) throw new BadRequestException(`${field} ต้องเป็น YYYY-MM-DD`);
  return String(v);
};

@Injectable()
export class FleetFeedService {
  constructor(private prisma: PrismaService) {}

  async feed(q: any) {
    const part = String(q.part || '');
    const since = iso(q.since, new Date(Date.now() - 400 * 864e5));
    if (part === 'cars') {
      return this.prisma.$queryRaw`SELECT car_id AS "carId", car_name AS "carName", car_registration AS "registration", car_brand AS "brand", car_model AS "model",
        car_mileage::float8 AS "mileage", status, create_at AS "createdAt", update_at AS "updatedAt" FROM car ORDER BY id`;
    }
    if (part === 'activities') {
      const items = await this.prisma.$queryRaw`SELECT ac_id AS "acId", name, way_of_calculator AS "unit", number_or_day AS "interval" FROM car_activity ORDER BY id`;
      const logs = await this.prisma.$queryRaw`SELECT acl_id AS "aclId", car_id AS "carId", ac_id AS "acId", detail, note, username, car_miles AS "carMiles", create_at AS "createdAt"
        FROM car_activity_log ORDER BY id`;
      return { items, logs };
    }
    if (part === 'refuels') {
      return this.prisma.$queryRaw`SELECT r.id, r.car_id AS "carId", r.price::float8 AS "amount", r.last_miles AS "mileage", r.create_at AS "at", r.updated_name AS "by",
        COALESCE((SELECT string_agg(u->>'name', ', ') FROM unnest(d.driver_users) u), d.name) AS "driverName"
        FROM driver_car_refuel r LEFT JOIN driver d ON d.driver_id = r.driver_id WHERE r.create_at >= ${since} ORDER BY r.id`;
    }
    if (part === 'mileage') {
      return this.prisma.$queryRaw`
        SELECT car_id AS "carId", NULLIF(regexp_replace(car_mileage, '[^0-9]', '', 'g'), '')::int AS mileage, update_at AS "at", 'route' AS kind
          FROM transportation_route WHERE car_id IS NOT NULL AND update_at >= ${since}
        UNION ALL
        SELECT car_id, (last_miles_start->>'number')::int, COALESCE((last_miles_start->>'updatedAt')::timestamptz, start_date, update_at), 'driver-start'
          FROM driver WHERE car_id IS NOT NULL AND last_miles_start IS NOT NULL AND update_at >= ${since}
        UNION ALL
        SELECT car_id, (last_miles_end->>'number')::int, COALESCE((last_miles_end->>'updatedAt')::timestamptz, end_date, update_at), 'driver-end'
          FROM driver WHERE car_id IS NOT NULL AND last_miles_end IS NOT NULL AND update_at >= ${since}`;
    }
    if (part === 'trips') {
      const from = day(q.from, 'from'), to = day(q.to, 'to');
      return this.prisma.$queryRaw`SELECT d.driver_id AS "driverId", d.car_id AS "carId", d.start_date AS "startDate", d.end_date AS "endDate", d.create_at AS "createdAt",
        (d.last_miles_start->>'number')::int AS "milesStart", (d.last_miles_end->>'number')::int AS "milesEnd",
        COALESCE((SELECT json_agg(json_build_object('userId', u->>'userId', 'name', u->>'name')) FROM unnest(d.driver_users) u), '[]'::json) AS "drivers",
        d.tr_id AS "trId", COALESCE(d.total_price, (SELECT SUM(x.bill_price) FROM driver_detail x WHERE x.driver_id = d.driver_id))::float8 AS "totalPrice",
        COALESCE((SELECT json_agg(DISTINCT jsonb_build_object('tptlId', r.tptl_id, 'name', r.name)) FROM transportation_route_detail r WHERE r.tr_id = d.tr_id), '[]'::json) AS "lines"
        FROM driver d
        WHERE d.car_id IS NOT NULL AND COALESCE(d.start_date, d.create_at) >= (${from}::date)::timestamp AT TIME ZONE 'Asia/Bangkok'
          AND COALESCE(d.start_date, d.create_at) < ((${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Bangkok') ORDER BY d.id`;
    }
    throw new BadRequestException('part ต้องเป็น cars | activities | refuels | mileage | trips');
  }
}

@Controller('report/fleet-feed')
@UseGuards(AuthGuard)
export class FleetFeedController {
  constructor(private s: FleetFeedService) {}

  @Get()
  feed(@Query() q: any) {
    return this.s.feed(q);
  }
}

@Module({
  controllers: [FleetFeedController],
  providers: [FleetFeedService, JwtService, PrismaService],
})
export class ReportFleetFeedModule {}
