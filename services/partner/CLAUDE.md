# service: partner

ระบบผู้แทนบริษัท (เว็บแยกให้ผู้แทน/เซลล์ของบริษัทยา) — path `/api/partner/*`, port 5200, schema `partner`, user `partner_app`

แบบเต็ม: workspace [`../../../docs/design/REP-PORTAL-DESIGN-v1.md`](../../../docs/design/REP-PORTAL-DESIGN-v1.md) · ที่มา SRC-0100 + คำตอบผู้ใช้ 2026-12-20 (VAL-0019 บางส่วน: เว็บแยก ใช้ได้ทั้งมือถือและคอม, ร้านสร้างบัญชีแล้วส่งลิงก์ตั้งรหัส, ผู้แทนเห็นแผนกตัวเอง + แผนกย่อย, "ไม่เน้นเป็น link แล้ว ทำเป็นระบบเลย")

## สถานะ (2026-12-20) — ช่วงที่ 1

- [x] บัญชีผู้แทน (แยกจากผู้ใช้ core) ผูกกับเซลล์ของ purchasing ได้หลายคน (หลายบริษัท/แผนก) · 1 เซลล์ = 1 บัญชี
- [x] ลิงก์ตั้งรหัสผ่าน 24 ชม. ใช้ครั้งเดียว (ออกใหม่ = ลิงก์เก่าใช้ไม่ได้, ลืมรหัสก็ใช้ทางนี้) · ล็อกอิน (รหัสผิด 5 ครั้ง ล็อก 15 นาที) · เปลี่ยนรหัส = ออกทุกเครื่อง
- [x] หน้าแรก: งานค้างต่อบริษัท/แผนก (PO รอตอบ/ค้างส่ง, ของคืนรอรับทราบ, ดีล/ข้อเสนอรอร้านตรวจ) + ประกาศจากร้าน
- [x] งาน PO / ดีล / ของคืน / ข้อเสนอ / อัปโหลดไฟล์ ผ่าน purchasing (กฎเดิมทั้งหมด)
- [x] ฝั่งร้าน: บัญชี (สร้าง/แก้/ผูกเซลล์/ปิด/ปลดล็อก/ประวัติ) + ประกาศ (ถึงทุกบริษัท/บางบริษัท ปักหมุด ช่วงวัน คนอ่าน)
- [ ] ช่วงถัดไป (ยังไม่ทำ — รอคำตอบ VPACK-019): เสนอสินค้าใหม่, นัดหมาย, ข้อมูลการขายตามสิทธิ์ (ดู 1 ชม. ฯลฯ), เป้ายอดขาย, เช่าพื้นที่, กระดิ่งของผู้แทน, รูปนามบัตร

## วิธีทำงาน

- **ผู้แทน** ล็อกอินที่ `/api/partner/rep/login` → cookie `st_rep` (httpOnly, SameSite=Lax, Secure บน https, 12 ชม.) เป็น JWT HS256 เซ็นด้วย `PARTNER_JWT_SECRET` (`typ: rep`, `sv` = sessionVersion — ร้านปิดบัญชี/ผู้แทนเปลี่ยนรหัส = +1 → cookie เดิมใช้ไม่ได้) · token ของ core ใช้กับฝั่งผู้แทนไม่ได้ และ token ผู้แทนใช้กับ API พนักงานไม่ได้
- คำสั่งเขียนทุกตัวฝั่งผู้แทนต้องมี header `x-rep: 1` (กัน CSRF — เว็บอื่นส่ง header นี้ข้ามโดเมนไม่ได้โดยไม่ผ่าน CORS)
- รหัสผ่าน scrypt (N=16384) · ≥ 8 ตัว มีตัวอักษร+ตัวเลข ห้ามมีชื่อผู้ใช้
- **งานผู้แทน** ไม่มีสำเนาใน partner: partner ขอ "ลิงก์ session" ของเซลล์แต่ละคนจาก purchasing `POST internal/rep-sessions` (x-internal-key, อายุ 12 ชม., `created_by = svc:partner` ไม่แสดงในรายการลิงก์ของร้าน) เก็บในหน่วยความจำ แล้วเรียก `public/rep*` เดิม → กฎขอบเขตแผนก/ต้องรับทราบของคืน/จำกัดจำนวน อยู่ที่ purchasing ที่เดียว · token ไม่ถึงเบราว์เซอร์
- ขอบเขต: เซลล์เห็นงานของแผนกตัวเอง + แผนกย่อยทุกชั้น (`department.parent_id` ใน purchasing) + PO ของบริษัทที่ไม่ระบุแผนก · คนต่างบริษัทไม่เห็นกัน

## Endpoint

ฝั่งผู้แทน (`/rep/*`, cookie — ไม่ใช้ token core)

| Endpoint | ทำอะไร |
|---|---|
| `POST /rep/login {username, password}`, `POST /rep/logout` | เข้า/ออก |
| `POST /rep/invite/check {token}`, `POST /rep/invite/accept {token, password}` | ลิงก์ตั้งรหัสผ่าน (token อยู่หลัง `#` ของลิงก์ ไม่ถูกส่งไป server ใน URL/log) |
| `GET /rep/me`, `POST /rep/me {nickname, phone, lineId, email, territory}`, `POST /rep/password {current, password}` | ข้อมูลตัวเอง + บริษัท/แผนกที่ผูก, แก้ข้อมูลติดต่อ, เปลี่ยนรหัส |
| `GET /rep/dashboard` | งานค้างต่อเซลล์ (`groups[].counts`: poWaitingReply, poOpen, poToShip, poCancelled, returnsPending, returnsNeedAck, dealsPending, proposalsPending) + ประกาศ (ดึงจาก purchasing ไม่ได้ = กลุ่มนั้นมี `error`) |
| `GET /rep/announcements`, `POST /rep/announcements/:id/read` | ประกาศที่เห็น (ทุกบริษัท หรือบริษัทที่ผูก, อยู่ในช่วงวัน) |
| `GET/POST /rep/x/:repId/<kind>/<rest>` | ส่งต่อ purchasing `public/<kind>/<token><rest>` เฉพาะเซลล์ที่บัญชีผูก + path ในรายการ `ROUTES` (`rep` PO/รอบต่อรอง/ข้อความ/แจ้งส่ง/ไฟล์, `rep-deals` + submissions, `rep-returns` + ack/รูป, `rep-proposals`, `rep-files` อัปโหลด ≤ 8 MB) · POST ที่สำเร็จลง `audit_log` (REP_ACTION) |

ฝั่งร้าน (token core + สิทธิ์ใน `src/permissions.catalog.ts`)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /accounts?q&status&supplierId`, `GET /accounts/:id` | partner.view | รายการ / บัญชีเดียว + ลิงก์ที่ออก + ประวัติ (บัญชี + การกระทำของผู้แทน) |
| `POST /accounts {username, displayName, phone?, lineId?, email?, territory?, note?, repIds}` · `PATCH /accounts/:id` · `POST /accounts/:id/reps {repIds}` | partner.account.manage | สร้าง (สถานะ invited) / แก้ / ผูกเซลล์ชุดใหม่ (ตรวจกับ purchasing `internal/reps/resolve` — เซลล์ปิด/ไม่พบ/ผูกบัญชีอื่นแล้ว = 400) |
| `POST /accounts/:id/invite` | partner.account.manage | ลิงก์ตั้งรหัสผ่าน → `{path: "/partner/set-password#<token>", expiresAt}` (token แสดงครั้งเดียว) |
| `POST /accounts/:id/status {disabled, reason}` · `POST /accounts/:id/logout-all` | partner.account.manage | ปิด (ต้องมีเหตุผล, ยกเลิกลิงก์ค้าง) / เปิด · ออกทุกเครื่อง + ปลดล็อก |
| `GET /announcements`, `GET /announcements/:id/reads` | partner.view | ประกาศ + จำนวน/รายชื่อคนอ่าน |
| `POST /announcements {title, body, supplierIds?, pinned?, startsAt?, endsAt?}`, `PATCH /announcements/:id {…, active}` | partner.announcement.manage | เขียน/แก้/ปิด — `supplierIds` ว่าง = ทุกบริษัท |

ที่ purchasing (เพิ่มรอบนี้): `PATCH /departments/:id {parentId, name, active}` (supplier.manage — แม่ต้องบริษัทเดียวกัน ห้ามวน, trigger `department_parent_guard` ตรวจซ้ำ), `POST internal/rep-sessions`, `POST internal/reps/resolve` · ลิงก์เซลล์ที่ปิดใช้งานแล้วเปิดไม่ได้

## ฐานข้อมูล

- `rep_account` (CHECK status, username `^[a-z0-9._-]{3,60}$`), `rep_account_rep` (unique purchasing_rep_id), `rep_invite` (sha256), `announcement`, `announcement_read` (append-only), `app_setting`, `audit_log` (append-only) — migration `20261231100000_init_partner`
- ไม่มี FK ข้าม schema: เซลล์อ้าง id ของ purchasing (เก็บชื่อบริษัท/แผนกไว้แสดง — ค่าจริงอ่านจาก purchasing)

## Dev commands (จากโฟลเดอร์นี้)

```bash
ln -s ../finance/node_modules node_modules   # dependency ชุดเดียวกัน (เครื่อง dev)
npm run generate && npm test && npx nest build
# ครั้งแรก: ../../../tools/dev-db/setup-services.sh (สร้าง user + .env + migrate)
set -a && . ./.env && set +a && node dist/main
set -a && . ./.env && set +a && node test/e2e-partner.mjs   # ต้องเปิด purchasing (4200) ด้วย — 50 ข้อ
```

## Docker

`docker build -f services/partner/Dockerfile -t sangthong-partner .` — รันจาก root ของ repo; image ไม่รัน migrate เอง · nginx: `/svc/partner/` → `127.0.0.1:5200/api/partner/` (ปิด `/internal/`) · ⚠️ production: สร้าง user/migrate/ตั้ง `PARTNER_JWT_SECRET` ผู้ใช้ทำเองตาม runbook
