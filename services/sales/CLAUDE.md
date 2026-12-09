# service: sales (ขายหน้าร้าน / POS)

ขายหน้าร้าน: กะ บิล พักบิล รับชำระหลายช่องทาง เลขที่เอกสารตั้งรูปแบบเองได้ ยกเลิกบิล — path `/api/sales/*`, port 4700, schema `sales`, user `sales_app`

แบบเต็ม: [`../../../docs/design/POS-DESIGN-v1.md`](../../../docs/design/POS-DESIGN-v1.md) (repo เอกสาร all_feature) — ช่วงที่ 1 "ขายได้จริง"

## สถานะ (2026-12-09)

- [x] schema + migration 2 ตัว (ตัวที่ 2 = `user_pref` ปุ่มลัดรายคน; ตัวแรก = กฎ DB + ค่าเริ่ม: สาขา HQ, เครื่อง P01/P02, เลขที่ `TV{BB}{MM}-{SEQ:5}` / ใบยกเลิก `CN{BB}{MM}-{SEQ:4}`, ช่องทางชำระ 6 แบบ, ช่วงกะ เช้า/บ่าย/ดึก) — ลง dev DB ในเครื่องแล้ว **ยังไม่ลง UAT/production**
- [x] API ตามตารางด้านล่าง, unit test (`src/rules.spec.ts` — เลขที่เอกสาร, VAT ใน/นอก/ไม่มี, ส่วนลดกระจาย, รับชำระ/ทอน), e2e (`test/e2e-sales.mjs` — ต้องรัน master-data + inventory ด้วย)
- [x] หน้าเว็บ (frontend `app/page/pos/*`): หน้าขาย, บิลขาย/กะ, ตั้งค่า, ใบเสร็จ 80 มม. `/print/pos-receipt/[id]`
- [x] ปุ่มลัดตั้งได้รายคน + ค่าเริ่มของร้าน (2026-12-09) — รายการคำสั่ง/ปุ่มเริ่มต้นอยู่ฝั่งหน้าเว็บ `app/lib/pif/pos-keys.tsx`; service เก็บแค่คำสั่งที่เปลี่ยน
- [x] CI ตรวจอย่างเดียว (unit + e2e + docker build ในไฟล์ CI เดียวกับ purchasing)
- [ ] ช่วงต่อไป: สมาชิก/แต้ม/ประวัติแพ้ยา, ชุดยา/ฉลากยา/จอลูกค้า/ยาควบคุม, รายงาน (POS-DESIGN-v1 §6)

## ทำงานร่วมกับ service อื่น

| กับ | ทาง | ใช้ทำอะไร |
|---|---|---|
| master-data | `POST /api/master/internal/prices/resolve` (+ `priceLevel` เลือกระดับราคาเอง), `internal/products` | ราคา/หน่วย/ภาษี/ต้นทุนเฉลี่ย ทุกครั้งที่คำนวณบิล (หน้าขายค้นสินค้า/ลูกค้า/บาร์โค้ดจาก master-data ตรง) |
| master-data | `internal/units/lock`, `internal/price-alerts` (หลังบันทึกบิล ไม่สำเร็จไม่กระทบบิล) | ล็อกหน่วยที่ใช้แล้ว, บันทึกแจ้งเตือน "ขายต่ำกว่าทุน" ด้วยราคาที่ขายจริง (แก้ราคา/ส่วนลด) อ้างเลขที่บิล |
| inventory | outbox → `sale.completed` / `sale.voided` (`SALES_EVENT_TARGETS=inventory`) | ตัดสต๊อกทีละล็อต: ล็อตที่ระบุ (เลือกเอง/ยิง GS1) ก่อน → ตามค่าตั้ง `lot_pick_mode` fefo (ค่าเริ่ม) / fifo; สต๊อกไม่พอไม่บล็อก (ลงล็อต UNKNOWN ติดลบให้คลังตามแก้); ยกเลิก = คืนเข้าล็อต/จุดวางเดิม |

สินค้าใน inventory อ้างด้วย `stockProId` = `product.coreProId` ของ master-data — สินค้าที่ไม่มี core pro_id ใช้รหัสสินค้าใหม่ (7 หลัก) แทน

## Endpoint

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /setup?terminalId=` | ล็อกอิน | สาขา เครื่อง ช่องทางชำระ ช่วงกะ ชุดเลขที่ ค่าตั้ง + ค่าที่มีผลกับเครื่องนั้น (`effective`) |
| `PUT /settings` `{scopeType: branch\|terminal, scopeId, key, value}` | pos.settings | ค่าตั้ง (ดู `src/settings.ts`): vat_mode, receipt_print, shift_mode, require_shift, shift_cash_count, lot_pick_mode, sales_channel, default_price_level — เครื่องทับสาขา, `value: null` ที่เครื่อง = กลับไปใช้ค่าสาขา |
| `POST /doc-series/preview`, `POST /doc-series` | — / pos.settings | รูปแบบเลขที่: ข้อความ + token `{BRANCH} {TERMINAL} {YYYY} {YY} {BBBB} {BB} {MM} {DD} {SEQ:n}`, รันต่อสาขา/ต่อเครื่อง, รีเซ็ต ไม่/ปี/เดือน/วัน — ปฏิเสธรูปแบบที่ทำให้เลขชน (`checkPattern`); เปลี่ยน = ปิดชุดเดิม + ชุดใหม่ |
| `PATCH /branches/:id`, `POST/PATCH /terminals`, `/payment-methods`, `/shift-templates` | pos.settings | หัวใบกำกับภาษี, เครื่องขาย, ช่องทางชำระ (ต้องมีเลขอ้างอิงได้), ช่วงกะ — ไม่มีลบ ใช้ active=false |
| `GET /keymap`, `PUT /keymap/me` `{keys \| null}`, `PUT /keymap/default` `{keys \| null}` | ล็อกอิน / pos.sell (ของตัวเองเท่านั้น) / pos.settings | ปุ่มลัดหน้าขาย: `{ actionId: ["Alt+Q", …] }` เก็บเฉพาะที่ต่างจากค่าเริ่ม (ตรวจรูปแบบด้วย `checkKeymap`) — ของผู้ใช้อยู่ `user_pref` key `pos.keymap`, ของร้านอยู่ `app_setting` key `pos.keymap.default`; ใช้ ผู้ใช้ → ร้าน → ค่าในโค้ดหน้าเว็บ; `null` = ล้าง |
| `GET /shifts/current?terminalId=`, `GET /shifts`, `GET /shifts/:id` | pos.sell | กะ + ยอดที่ระบบคิด (แยกช่องทาง, เงินสด = ตั้งต้น + ขายสด + เข้า − ออก, ไม่นับบิลยกเลิก) — ไม่มี shift.manage เห็นเฉพาะกะตัวเอง |
| `POST /shifts/open`, `POST /shifts/:id/cash`, `POST /shifts/:id/close` | pos.sell (กะคนอื่น: shift.manage) | เปิดกะ (1 กะ/เครื่อง), เงินเข้า/ออก (ต้องมีเหตุผล), ปิดกะ (นับเงินสดถ้า `shift_cash_count`; ช่องทางอื่นว่าง = ตรงกับระบบ) |
| `POST /sales/quote` | pos.sell | คำนวณบิล (ไม่บันทึก): ราคา คำเตือน (ต่ำกว่าทุน/หน่วยไม่เปิดขาย) error ต่อบรรทัด ยอด VAT |
| `POST /sales/hold`, `GET /sales/held`, `DELETE /sales/:id` | pos.sell | พักบิล (ยังไม่มีเลขที่), ส่ง `saleId` = แทนบิลพักเดิม; ลบได้เฉพาะบิลพัก |
| `POST /sales/checkout` | pos.sell | รับชำระ: `payments: [{method, amount, ref}]` รวม ≥ ยอด, เกินได้เฉพาะเงินสด (ทอน) → ออกเลขที่ (ตอนนี้เท่านั้น) → บันทึก → `sale.completed` |
| `POST /sales/:id/void` `{reason}` | sale.void | ยกเลิกบิลที่ชำระแล้ว: ออกเลขใบยกเลิก + `sale.voided` (คืนสต๊อก) — บิลเดิมยังอยู่ |
| `GET /sales?from=&to=&status=&q=&terminalId=&shiftId=`, `GET /sales/:id` | pos.sell | บิลขาย — ไม่มี shift.manage เห็นเฉพาะบิลที่ตัวเองเป็นผู้ขาย |
| `GET /audit?entity=&scope=&scopeRef=&actor=&from=&to=` | audit.view | ประวัติ — scope `TERMINAL`/`BRANCH` = ทุกอย่างของเครื่อง/สาขา |

## กฎที่ฐานข้อมูลบังคับเอง (migration ท้ายไฟล์)

| กฎ | วิธี |
|---|---|
| บิลชำระแล้วห้ามลบ ห้ามแก้ยอด/เลขที่/ลูกค้า/ผู้ขาย — เปลี่ยนได้ทางเดียว paid → voided; บิลยกเลิกอ่านอย่างเดียว | trigger `sale_lock` |
| รายการ/การชำระแก้ได้เฉพาะตอนบิลยัง held (checkout จึงใส่รายการตอน held แล้วค่อยเปลี่ยนเป็น paid ใน transaction เดียว) | trigger `sale_line_lock`, `sale_payment_lock` |
| เลขที่/เลขใบยกเลิกห้ามซ้ำในสาขา, ชุดเลขที่ใช้อยู่ 1 ชุด/ชนิดเอกสาร/สาขา, กะเปิด 1 กะ/เครื่อง | partial unique |
| `audit_log`, `cash_movement` append-only | trigger `forbid_change` |
| จำนวน > 0, ส่วนลด ≤ ราคา, ยอด ≥ 0, ชำระ > 0, รูปแบบต้องมี `{SEQ` | CHECK |

## เลขที่เอกสาร (`src/support.ts` `nextDocNo`)

ตัวนับ `doc_counter` (ชุด × เครื่อง/ทั้งสาขา × งวด ตามเวลาไทย) ล็อกแถวด้วย `INSERT … ON CONFLICT DO UPDATE … RETURNING` ใน transaction เดียวกับบิล → ไม่ข้าม ไม่ซ้ำ; ถ้าเลขที่ได้เคยออกไปแล้วในสาขา (เช่น เปลี่ยนรูปแบบกลับเป็นแบบเดิม) ข้ามไปเลขถัดไปให้เอง

## Log (ใครทำอะไร)

ทุก endpoint ที่เขียนข้อมูลเรียก `audit(tx, actor, entity, ref, action, detail, [scope, scopeRef])` ใน transaction เดียวกัน — บิล/กะ ส่ง `['TERMINAL', terminalId]`; log การขายเก็บ `notable` = แก้ราคา (จาก→เป็น), ส่วนลดต่อหน่วย, ต่ำกว่าทุน, ส่วนลดท้ายบิล (ส่วนลดไม่จำกัด แค่บันทึก — ตกลงกับผู้ใช้ 2026-12-09)

## Dev commands (จากโฟลเดอร์นี้)

```bash
# ครั้งแรก/สร้างใหม่: ../../../tools/dev-db/setup-services.sh (สร้าง user + .env + migrate ทุก service รวม sales)
ln -s ../membersoft-bridge/node_modules node_modules   # dependency ชุดเดียวกับ service อื่น (เครื่อง dev)
npm run generate       # prisma generate → generated/prisma
npm test               # jest — src/rules.spec.ts
npm run start          # หรือรันพร้อม service อื่น: tools/dev-db/run-services.sh (launch config "services")
npm run migrate:deploy # migrate deploy เท่านั้น
set -a && . ./.env && set +a && node test/e2e-sales.mjs   # e2e (สร้างสินค้า "E2E POS …" ใน master-data + รับเข้า inventory + ขาย/ยกเลิก/ปิดกะ บนเครื่อง P02)
```

## Docker

`docker build -f services/sales/Dockerfile -t sangthong-sales .` — **รันจาก root ของ repo**; image ไม่รัน migrate เอง

⚠️ production/UAT: สร้าง user (`scripts/db/create-sales-user.sql`) และ migrate ต้องให้ผู้ใช้อนุมัติและรันเองทุกครั้ง (กฎใน root CLAUDE.md)
