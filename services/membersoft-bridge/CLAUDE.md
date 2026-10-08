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

ช่องถัดไปตาม brief: `customer-credits`, `stock-movements`, `sold-lots`, `store-sales`

## ฐานข้อมูล

- Prisma schema ของตัวเองที่ `prisma/schema.prisma` (ไม่ใช้ `libs/prisma`) ตารางทั้งหมดอยู่ใน PostgreSQL schema **`bridge`** — `BRIDGE_DATABASE_URL` ต้องลงท้าย `?schema=bridge` ไม่งั้น `config.ts` ไม่ยอมเริ่ม
- ตาราง `bridge.receipt` / `bridge.receipt_line` = คิวใบรับสินค้า ระบบจัดซื้อเป็นผู้ใส่ (`ReceiptStore.enqueue`) ไม่เปิดเป็น HTTP
- controller ใช้ `ReceiptStore` interface — test ใช้ `MemoryReceiptStore` ไม่ต้องมีฐานข้อมูล
- **ยังไม่ได้สร้างตารางบน DB จริง** — `prisma migrate`/`db push` ต้องถามผู้ใช้ก่อนเสมอ (คำเตือน Production Database ใน `CLAUDE.md` ที่ root)

## ความปลอดภัย

- `BRIDGE_API_KEY` บังคับ ≥ 32 ตัวอักษร — ไม่มีค่า default ในโค้ด (service ไม่ยอมเริ่ม) และต้อง**ไม่ใช่**ค่าเดียวกับ key ที่ ecommerce ใช้ยิงเข้า core
- เทียบ key แบบ timing-safe (`src/common/bridge-key.guard.ts`)
- log ทุก request ผ่าน `displayUrl()` ซึ่งซ่อน `key=***` — ห้ามเขียน `req.originalUrl`/`req.url` ลง log หรือฐานข้อมูลตรง ๆ
- คำตอบมี `Cache-Control: no-store` และปิด `X-Powered-By`
- ข้อความ error ผ่าน `maskKey()` เสมอ — 404 ของ Nest ใส่ URL เต็ม (`Cannot GET /…?key=…`) มาในข้อความ
- `BRIDGE_ALLOWED_IPS` จำกัด IP ได้ (ต้องตั้ง `TRUST_PROXY=true` เมื่ออยู่หลัง nginx) — container ผูกพอร์ตกับ `127.0.0.1` เท่านั้น จึงปลอม `X-Forwarded-For` จากภายนอกไม่ได้

## Dev commands

```bash
cd services/membersoft-bridge
npm install
npm run generate                # prisma generate (schema bridge) — ไม่แตะข้อมูล
cp .env.example .env            # แล้วใส่ BRIDGE_API_KEY (openssl rand -hex 32) และ BRIDGE_DATABASE_URL
npm test                        # jest — ไม่ต้องใช้ฐานข้อมูล
npm run dev                     # อ่าน .env ให้เองเมื่อใช้ Node ≥ 20.12 (process.loadEnvFile) — Node เก่ากว่านั้นต้อง export เอง
curl "http://localhost:4100/api/bridge/echo?key=$BRIDGE_API_KEY&pi=ร89&pn=แก้วน้ำ"
scripts/try.sh 'receipts?limit=1'          # ยิง request ไป server ในเครื่อง — โหลด key จาก .env และเติมให้เอง
scripts/try.sh --no-key 'echo?pi=1' -i     # ไม่ใส่ key (ทดสอบ 401); ตัวเลือก curl ใส่ท้ายได้
```

`npm run dev` ต้องต่อฐานข้อมูลได้ (`prisma.$connect()` ตอนเริ่ม) — เช็คว่า `BRIDGE_DATABASE_URL` ชี้ที่ไหนก่อนรัน

## Build & deploy

- Dockerfile: `services/membersoft-bridge/Dockerfile` — build จาก root เสมอ: `docker build -f services/membersoft-bridge/Dockerfile -t sangthong-membersoft-bridge .`
- CI: `.github/workflows/release-deploy-bridge.yml` — trigger ด้วย tag `bridge-vX.Y.Z` (แยกจาก tag `vX.Y.Z` ของ core), รัน test ก่อน build, ใช้ environment `production` (รอ approve) แบบเดียวกับ core
- **Setup บน server ครั้งแรก (ทำเอง ต้องใช้สิทธิ์ server):**
  1. สร้าง `/opt/sangthong-membersoft-bridge/.env` จาก `.env.example` — `BRIDGE_API_KEY` ใหม่, `BRIDGE_DATABASE_URL` (`?schema=bridge`), `TRUST_PROXY=true`, `BRIDGE_ALLOWED_IPS` = IP ขาออกของเครื่อง MemberSoft (ถ้าคงที่)
  2. เพิ่ม nginx location ใน server block ของ `sangthongadmin.com` (https) ให้ path ใหม่ไปที่ container นี้ — ต้องเจาะจงกว่า location เดิมที่ส่ง `/public/api/` ไป core:
     ```nginx
     location /public/api/bridge/ {
         proxy_pass http://127.0.0.1:4100/api/bridge/;
         proxy_set_header X-Forwarded-For $remote_addr;
         access_log off;   # ที่อยู่มี ?key= — ถ้าต้องการ log ให้ตั้ง log_format ที่ไม่บันทึก $args
     }
     ```
  3. `nginx -t && systemctl reload nginx` แล้วทดสอบ `https://sangthongadmin.com/public/api/bridge/health`

## ปัญหาที่เจอบ่อย

- **TS2322/TS2345 เรื่อง `Buffer` ไม่ตรงกับ `Uint8Array<ArrayBufferLike>`** — เกิดเมื่อ TypeScript ≥ 5.7 ใช้กับ `@types/node` 18.16 (core ปักไว้ที่ 18.16.12) แก้ด้วย `@types/node@^18.19` (service นี้ใช้แล้ว)
