# Service: membersoft-bridge

ช่องรับส่งข้อมูลระหว่าง **MemberSoft (FoxPro)** กับระบบ Admin ช่วงเปลี่ยนผ่าน — MemberSoft เรียก service นี้ **ตรง** (ไม่ผ่าน ecommerce) แยกจาก `services/core` เพื่อปิดทิ้งได้ทั้งก้อนเมื่อเลิกใช้ MemberSoft

ที่มาของการออกแบบ (นอก repo นี้): `docs/membersoft-bridge-brief.html` และ `docs/ARCHITECTURE-SERVICES.md` ข้อ 6 ในโฟลเดอร์ requirement ของโปรเจกต์

## ข้อจำกัดของ MemberSoft ที่ต้องรู้ก่อนแก้โค้ด

- เรียกได้ **GET อย่างเดียว** — ทุกช่องรับข้อมูลจาก query string ส่ง header เองไม่ได้ ดังนั้น key อยู่ใน `?key=`
- ภาษาไทยในที่อยู่เป็น **UTF-8** — อาจมาแบบ percent-encode หรือไบต์ดิบ (`src/common/raw-query.ts` รองรับทั้งสองแบบ **ห้ามใช้ `req.query` ของ Express** เพราะไบต์ดิบจะเพี้ยน)
- อ่านคำตอบได้ — รูปแบบหลักคือข้อความคั่น `|` บรรทัดละแถว ปิดท้าย `END|<จำนวนแถว>` (`src/common/pipe-format.ts`); error ตอบเป็น `ERR|<status>|<ข้อความ>`
- ชื่อพารามิเตอร์ใช้ชุดเดียวกับที่ MemberSoft ส่งให้ ecommerce อยู่แล้ว: `bi` บิล, `cus` ลูกค้า, `pi` สินค้า, `pn` ชื่อสินค้า, `qty`, `un` หน่วย, `pri`, `amt`, `dc`, `ui` ผู้ทำรายการ (+ ใหม่: `ln` ลำดับบรรทัด, `lot`, `exp`, `dt`)

## ช่องที่มีตอนนี้

| Path | ใช้ key | ทำอะไร |
|---|---|---|
| `GET /api/bridge/health` | ไม่ | ตอบ `OK` สำหรับ healthcheck |
| `GET /api/bridge/echo?key=…&<อะไรก็ได้>` | ใช่ | ตอบกลับพารามิเตอร์ทั้งหมด (ยกเว้น key) + `ENCODING|ascii/percent-utf8/raw-utf8` — ให้โปรแกรมเมอร์ MemberSoft ทดสอบภาษาไทยและการอ่านคำตอบ; `&fmt=json` ตอบเป็น JSON; ไม่แตะฐานข้อมูล |
| `GET /api/bridge/receipts?key=…&limit=50` | ใช่ | ใบรับสินค้าที่ MemberSoft ยังไม่ยืนยัน เรียงตาม `seq` — แถว `H|id|เลขใบรับ|PO|วันเวลารับ|รหัสผู้ขาย|Invoice|VAT/NOVAT|จำนวนบรรทัด` + `L|id|ลำดับ|รหัสสินค้า|หน่วย|จำนวน|ราคา/หน่วย|ส่วนลด|ล็อต|วันหมดอายุ`; `limit` 1–200; `&fmt=json` ได้ |
| `GET /api/bridge/receipts/ack?key=…&id=…&doc=…` | ใช่ | MemberSoft ยืนยันว่าลงยอดแล้ว — ตอบ `OK|id|doc`, ยืนยันซ้ำตอบ `OK|id|<doc ครั้งแรก>|ALREADY`, ไม่พบ 404 |
| `GET /api/bridge/customer-credits?key=…&limit=50` | ใช่ | **ช่อง D** — CN ลูกค้าที่ออกแล้วและลูกค้าเลือก "หักบิลถัดไป/หักตอนเก็บเงิน" (ไม่ใช่ "ส่งของแทน") — `H|id|เลข CN|วันเวลา|รหัสลูกค้า MemberSoft|บิลเดิม|NEXT_BILL หรือ COLLECT|สาเหตุ|% หัก|ยอดสุทธิ|VAT/NOVAT|จำนวนบรรทัด` + `L|id|ลำดับ|รหัสสินค้า|หน่วย|จำนวน|ราคา/หน่วย|ยอดบรรทัด` · ยอดบรรทัดคือก่อนหัก % ส่วนหัวคือยอดสุทธิ |
| `GET /api/bridge/customer-credits/ack?key=…&id=…&doc=…` | ใช่ | ยืนยันแบบเดียวกับ receipts |
| `GET /api/bridge/stock-movements?key=…&limit=50` | ใช่ | **ช่อง E** — ยอดที่กลับเป็นสต๊อกขาย: `M|id|RETURN_RESTOCK หรือ SUPPLIER_REPLACEMENT|วันเวลา|รหัสสินค้า|หน่วย|จำนวน|ล็อต|วันหมดอายุ|เลข RT/SR` (ของหมดอายุ/รอส่งบริษัท/ตัดทิ้ง ไม่เข้าคิวนี้) |
| `GET /api/bridge/stock-movements/ack?key=…&id=…&doc=…` | ใช่ | ยืนยันแบบเดียวกับ receipts |
| `GET /api/bridge/sold-lots?key=…&bi=…&ln=…&pi=…&un=…&qty=…&lot=…&exp=YYYY-MM-DD` | ใช่ | **ช่อง F** — MemberSoft ส่งล็อตที่ขายรายบรรทัดบิล ตอบ `OK` (ส่งซ้ำ บิล+ลำดับ+ล็อต = แทนค่าเดิม; เลขบิลตัดช่องว่าง/ไม่สนตัวพิมพ์); ไม่ใส่ pi/ln/lot = ดูที่บันทึกของบิลนั้น (`S|…`) — ตอนนี้ **เก็บอย่างเดียว** ยังไม่มี service ไหนอ่านไปใช้ตรวจของคืน |
| `POST /api/bridge/internal/events` | header `x-internal-key` (ไม่ใช่ `?key=`) | รับเหตุการณ์จาก outbox: `goods.received` (purchasing → ใบรับ), `bridge.credit`, `bridge.stock_movement` (returns) — ซ้ำ = ข้าม, ชนิดอื่น = `ignored`; **nginx ต้องไม่เปิดออกนอกเครื่อง** |

`store-sales` ตัดแล้ว — ขายทุกช่องทางรวมหน้าร้านเข้า Admin อยู่แล้ว (SRC-0043) · ช่อง B (ผู้ขาย/ต้นทุนตั้งต้น) ไม่ใช่ช่อง HTTP: ส่งเป็นไฟล์ CSV แล้วนำเข้าด้วย `tools/import/` (ดู [docs/MEMBERSOFT-DATA-NEEDED.md](../../../docs/MEMBERSOFT-DATA-NEEDED.md))

### ใครใส่ข้อมูลเข้าคิว (service อื่นส่งเหตุการณ์มาที่นี่)

| เหตุการณ์ | จาก | เมื่อไหร่ |
|---|---|---|
| `goods.received` | purchasing | รับของเข้าคลังจริง (รวมที่พี่แจ็คอนุมัติรับไม่ตรง) — ราคา/หน่วย = ต้นทุนจริงต่อหน่วยซื้อ (รวมผลของแถม) |
| `bridge.credit` | returns | ออก CN ลูกค้า (settle = next_bill/collect เท่านั้น) — รหัสลูกค้าใช้ `cusIdMembersoft` จาก core ถ้าไม่มีใช้รหัส Admin |
| `bridge.stock_movement` | returns | ตรวจแล้วกลับสต๊อกขาย (พี่แจ็คตรวจเอง/อนุมัติ) และรับของชดเชยจากบริษัทที่เข้าสต๊อกขาย |

**ส่งเมื่อใส่ `bridge=http://127.0.0.1:4100` ใน `PEER_URLS` ของ purchasing/returns เท่านั้น** — ไม่ใส่ = ไม่สร้างแถวใน outbox (ไม่ค้าง) แต่ถ้าเปิดทีหลัง ใบรับ/CN ที่เกิดก่อนหน้านั้นจะไม่ย้อนส่ง

## ฐานข้อมูล

- Prisma schema ของตัวเองที่ `prisma/schema.prisma` (ไม่ใช้ `libs/prisma`) ตารางทั้งหมดอยู่ใน PostgreSQL schema **`bridge`** — `BRIDGE_DATABASE_URL` ต้องลงท้าย `?schema=bridge` ไม่งั้น `config.ts` ไม่ยอมเริ่ม
- ตาราง `receipt` / `receipt_line` (ช่อง A), `customer_credit` / `customer_credit_line` (D), `stock_movement` (E), `sold_lot` (F) — คิวทั้งหมดผู้ใส่คือ `POST /internal/events` (ไม่เปิดเป็น HTTP ให้ MemberSoft) · id ของแถวผูกกับเอกสารต้นทาง (`grn_…`, `cnc_…`, `mv_<event>_n`) จึงส่งเหตุการณ์ซ้ำได้
- controller ใช้ `ReceiptStore` / `BridgeStore` interface — test ใช้ `MemoryReceiptStore` / `MemoryBridgeStore` ไม่ต้องมีฐานข้อมูล
- **migration อยู่ที่ `prisma/migrations/`** — สร้างตารางด้วย `npm run migrate:deploy` เท่านั้น (ห้าม `db push` / `migrate dev` / `migrate reset` กับ DB ที่มีข้อมูลจริง) migration มีแต่ `CREATE` ใน schema `bridge` และเก็บ `_prisma_migrations` ของตัวเองใน `bridge` ไม่ปนกับ core
- **DB user แยก `bridge_app`** สร้างด้วย `scripts/db/create-bridge-user.sql` (รันซ้ำได้, ต้องใช้ superuser/เจ้าของ DB): เป็นเจ้าของ schema `bridge`, `search_path = bridge`, ไม่มีสิทธิ์อ่าน/เขียนตารางใน `public` — สคริปต์พิมพ์ `readable_tables_outside_bridge` ท้ายสุด ต้องเป็น 0
  - Postgres ≤ 14: role `PUBLIC` ยังมีสิทธิ์ `CREATE` ใน schema `public` โดย default → `bridge_app` สร้างตารางใหม่ใน `public` ได้ (แต่อ่านตารางของ core ไม่ได้) สคริปต์ไม่ revoke ให้เพราะกระทบ user อื่น
  - ถ้าตารางเคยสร้างด้วย `db push` (เช่นเครื่อง dev) ให้ baseline: `npx prisma migrate resolve --applied 20261008000000_init_receipts`
- **ยังไม่ได้สร้างบน prod** — ต้องถามผู้ใช้ก่อนเสมอ (คำเตือน Production Database ใน `CLAUDE.md` ที่ root) ลำดับ: รันสคริปต์สร้าง user → ตั้ง `BRIDGE_DATABASE_URL` เป็น `bridge_app` → `npm run migrate:deploy` (จากเครื่องที่ต่อ DB ได้ — image ไม่มี Prisma CLI)
- service ห้ามอ่าน/เขียน schema อื่นตรง ๆ — อ่านข้อมูล service อื่นผ่าน REST ภายใน, เหตุการณ์ผ่าน outbox (`docs/ARCHITECTURE-SERVICES.md` ข้อ 5)

## ความปลอดภัย

- `BRIDGE_API_KEY` บังคับ ≥ 32 ตัวอักษร — ไม่มีค่า default ในโค้ด (service ไม่ยอมเริ่ม) และต้อง**ไม่ใช่**ค่าเดียวกับ key ที่ ecommerce ใช้ยิงเข้า core
- เทียบ key แบบ timing-safe (`src/common/bridge-key.guard.ts`)
- `INTERNAL_EVENT_KEY` บังคับ ≥ 32 ตัวและ**ต้องไม่ซ้ำ** `BRIDGE_API_KEY` (ตัวหลังอยู่ใน URL ที่ MemberSoft เห็น) — ใช้ค่าเดียวกับที่ purchasing/returns ใช้ส่งเหตุการณ์ (`src/common/internal-key.guard.ts`)
- log ทุก request ผ่าน `displayUrl()` ซึ่งซ่อน `key=***` — ห้ามเขียน `req.originalUrl`/`req.url` ลง log หรือฐานข้อมูลตรง ๆ
- คำตอบมี `Cache-Control: no-store` และปิด `X-Powered-By`
- ข้อความ error ผ่าน `maskKey()` เสมอ — 404 ของ Nest ใส่ URL เต็ม (`Cannot GET /…?key=…`) มาในข้อความ
- `BRIDGE_ALLOWED_IPS` จำกัด IP ได้ (ต้องตั้ง `TRUST_PROXY=true` เมื่ออยู่หลัง nginx) — container ผูกพอร์ตกับ `127.0.0.1` เท่านั้น จึงปลอม `X-Forwarded-For` จากภายนอกไม่ได้

## Dev commands

```bash
cd services/membersoft-bridge
npm install
npm run generate                # prisma generate (schema bridge) — ไม่แตะข้อมูล
npm run migrate:status          # ดูว่า migration ไหนยังไม่ได้รันบน DB ที่ BRIDGE_DATABASE_URL ชี้
npm run migrate:deploy          # สร้าง/อัปเดตตารางใน schema bridge — กับ prod ต้องถามผู้ใช้ก่อน
cp .env.example .env            # แล้วใส่ BRIDGE_API_KEY + INTERNAL_EVENT_KEY (openssl rand -hex 32 คนละค่า) และ BRIDGE_DATABASE_URL
# เครื่อง dev: bash tools/dev-db/setup-services.sh สร้าง user + .env + migrate ให้ทั้ง 5 service (รวม bridge)
npm test                        # jest — ไม่ต้องใช้ฐานข้อมูล
npm run dev                     # อ่าน .env ให้เองเมื่อใช้ Node ≥ 20.12 (process.loadEnvFile) — Node เก่ากว่านั้นต้อง export เอง
curl "http://localhost:4100/api/bridge/echo?key=$BRIDGE_API_KEY&pi=ร89&pn=แก้วน้ำ"
scripts/try.sh 'receipts?limit=1'          # ยิง request ไป server ในเครื่อง — โหลด key จาก .env และเติมให้เอง
scripts/try.sh --no-key 'echo?pi=1' -i     # ไม่ใส่ key (ทดสอบ 401); ตัวเลือก curl ใส่ท้ายได้
```

`npm run dev` ต้องต่อฐานข้อมูลได้ (`prisma.$connect()` ตอนเริ่ม) — เช็คว่า `BRIDGE_DATABASE_URL` ชี้ที่ไหนก่อนรัน

## Build & deploy

- Dockerfile: `services/membersoft-bridge/Dockerfile` — build จาก root เสมอ: `docker build -f services/membersoft-bridge/Dockerfile -t sangthong-membersoft-bridge .`
- CI/deploy อัตโนมัติ: ไม่มีแล้ว — `release-deploy-bridge.yml` ถูกลบ 2026-11-04 (ไม่เคยรันสำเร็จ) ดู [CI/CD ใน root CLAUDE.md](../../CLAUDE.md#cicd); deploy ทำมือเท่านั้น
- **Setup บน server ครั้งแรก (ทำเอง ต้องใช้สิทธิ์ server):**
  0. สร้าง user `bridge_app` + ตาราง: `psql … -v pw=… -f scripts/db/create-bridge-user.sql` แล้ว `npm run migrate:deploy` (ดูหัวข้อฐานข้อมูล)
  1. สร้าง `/opt/sangthong-membersoft-bridge/.env` จาก `.env.example` — `BRIDGE_API_KEY` ใหม่, `INTERNAL_EVENT_KEY` = ค่าเดียวกับของ 4 service อื่น, `BRIDGE_DATABASE_URL` (user `bridge_app`, `?schema=bridge`), `TRUST_PROXY=true`, `BRIDGE_ALLOWED_IPS` = IP ขาออกของเครื่อง MemberSoft (ถ้าคงที่)
  2. เพิ่ม nginx location ใน server block ของ `sangthongadmin.com` (https) ให้ path ใหม่ไปที่ container นี้ — ต้องเจาะจงกว่า location เดิมที่ส่ง `/public/api/` ไป core:
     ```nginx
     location /public/api/bridge/ {
         proxy_pass http://127.0.0.1:4100/api/bridge/;
         proxy_set_header X-Forwarded-For $remote_addr;
         access_log off;   # ที่อยู่มี ?key= — ถ้าต้องการ log ให้ตั้ง log_format ที่ไม่บันทึก $args
     }
     ```
     (`/internal/` ไม่ต้องเปิดออกนอกเครื่อง — location ข้างบนต้องตามด้วย `location ~ ^/public/api/bridge/internal/ { return 404; }` ก่อนหน้า) และให้ purchasing/returns ใส่ `bridge=http://127.0.0.1:4100` ใน `PEER_URLS`
  3. `nginx -t && systemctl reload nginx` แล้วทดสอบ `https://sangthongadmin.com/public/api/bridge/health`

## ปัญหาที่เจอบ่อย

- **อย่าอัปเกรด Node ของ image bridge เกิน 18 โดยไม่ทดสอบ "ไทยไบต์ดิบ"** — MemberSoft ส่งภาษาไทยเป็นไบต์ UTF-8 ดิบใน URL (ไม่ percent-encode) Node 22/24 และ 20.x รุ่นล่าสุดตอบ `400 Bad Request` ตั้งแต่ตัวแยก HTTP (ก่อนถึงโค้ดเรา; `--insecure-http-parser` ก็ไม่ช่วย) — ตอนนี้ Dockerfile ใช้ `node:18` และ CI ของ bridge ใช้ Node 18 ตาม; test `echo.spec.ts › รับภาษาไทยที่ส่งเป็นไบต์ดิบได้` จะแดงถ้าเจอปัญหานี้ · ถ้าจำเป็นต้องขึ้น Node: ให้ nginx แปลงไบต์ดิบเป็น percent-encoding ก่อนส่งต่อ (หรือคุยกับ MemberSoft ให้ encode) แล้วทดสอบด้วย `curl --data-urlencode`/เครื่องมือที่ส่งไบต์ดิบจริง ผ่าน nginx ของจริง

- **TS2322/TS2345 เรื่อง `Buffer` ไม่ตรงกับ `Uint8Array<ArrayBufferLike>`** — เกิดเมื่อ TypeScript ≥ 5.7 ใช้กับ `@types/node` 18.16 (core ปักไว้ที่ 18.16.12) แก้ด้วย `@types/node@^18.19` (service นี้ใช้แล้ว)

## ช่องภายใน (2026-11-26)

`GET /api/bridge/internal/sold-lots?bill=` (header `x-internal-key`) — service returns อ่านล็อตที่ขายของบิล

## REST API v1 (JSON) สำหรับ MemberSoft (2026-11-28)

- `/api/bridge/v1/*` — key ใน header (`Authorization: Bearer` หรือ `X-API-Key`, ค่า `BRIDGE_API_KEY` เดิม), error `{error:{code,message,details}}`, body ≤ 5MB; โค้ด `src/v1/`, คู่มือฝั่ง MemberSoft `../docs/MEMBERSOFT-API-V1.md` + `.openapi.yaml` (แก้ API ต้องแก้ทั้งสองไฟล์)
- `GET ping` · `POST/GET sold-lots` (เขียน `sold_lot` ใช้จริงทันที) · `POST/GET imports/:dataset` (พักใน `inbound_record`) · `GET receipts|customer-credits|stock-movements` + `POST …/:id/ack`
- นำข้อมูลตั้งต้นเข้าจริง: `tools/import/from-bridge.mjs <ชุด> out.csv` → ตัวนำเข้าเดิม (dry-run ก่อน)
- ช่องเดิม `?key=` ยังใช้ได้
