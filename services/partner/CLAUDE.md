# service: partner

ระบบผู้แทนบริษัท (เว็บแยกให้ผู้แทน/เซลล์ของบริษัทยา) — path `/api/partner/*`, port 5200, schema `partner`, user `partner_app`

แบบเต็ม: workspace [`../../../docs/design/REP-PORTAL-DESIGN-v1.md`](../../../docs/design/REP-PORTAL-DESIGN-v1.md) · ที่มา SRC-0100 + คำตอบผู้ใช้ 2026-12-20 (VAL-0019 บางส่วน: เว็บแยก ใช้ได้ทั้งมือถือและคอม, ร้านสร้างบัญชีแล้วส่งลิงก์ตั้งรหัส, ผู้แทนเห็นแผนกตัวเอง + แผนกย่อย, "ไม่เน้นเป็น link แล้ว ทำเป็นระบบเลย")

## สถานะ (2026-12-21) — ช่วงที่ 1–3

- [x] บัญชีผู้แทน (แยกจากผู้ใช้ core) ผูกกับเซลล์ของ purchasing ได้หลายคน (หลายบริษัท/แผนก) · 1 เซลล์ = 1 บัญชี
- [x] ลิงก์ตั้งรหัสผ่าน 24 ชม. ใช้ครั้งเดียว (ออกใหม่ = ลิงก์เก่าใช้ไม่ได้, ลืมรหัสก็ใช้ทางนี้) · ล็อกอิน (รหัสผิด 5 ครั้ง ล็อก 15 นาที) · เปลี่ยนรหัส = ออกทุกเครื่อง
- [x] หน้าแรก: งานค้างต่อบริษัท/แผนก (PO รอตอบ/ค้างส่ง, ของคืนรอรับทราบ, ดีล/ข้อเสนอรอร้านตรวจ) + ประกาศจากร้าน
- [x] งาน PO / ดีล / ของคืน / ข้อเสนอ / อัปโหลดไฟล์ ผ่าน purchasing (กฎเดิมทั้งหมด)
- [x] ฝั่งร้าน: บัญชี (สร้าง/แก้/ผูกเซลล์/ปิด/ปลดล็อก/ประวัติ) + ประกาศ (ถึงทุกบริษัท/บางบริษัท ปักหมุด ช่วงวัน คนอ่าน)
- [x] **ช่วงที่ 2 ตารางนัด (2026-12-21, VAL-0020 R19-A1/A2):** ผู้รับนัดหลายคน (พี่แจ็ค + คนอื่น) ลงช่วงว่าง ความยาวต่อนัดตั้งเองต่อช่วง (ทำซ้ำรายสัปดาห์ได้) → ผู้แทนจองช่องว่าง = อนุมัติทันที · ร้านเลื่อน/ยกเลิกได้เลย ผู้แทนไม่ต้องกดรับ (เห็นแจ้งเตือนที่หน้าแรก/หน้านัด จนกดรับทราบ) · นัดใหม่/ผู้แทนยกเลิก ขึ้นกระดิ่งร้าน (notify) จนผู้รับนัดกดรับทราบ · บันทึกผล มา/ไม่มา · ค่าตั้ง จองล่วงหน้าไม่เกิน N วัน (60) / ก่อนเวลาอย่างน้อย N ชม. (1)
- [x] **ช่วงที่ 3 (2026-12-21, VAL-0020 R19-P1/C1):** ผู้แทน**เสนอสินค้าใหม่** (ชื่อ หน่วยเล็ก→ใหญ่ ≤6 + ตัวคูณ บาร์โค้ด ราคาทุน/ขายแนะนำ, ข้อมูลยา, ดีลเปิดตัวเป็นหัวข้อ ≤10, ส่วนลดเพิ่ม, รูป/PDF ≤12) → ร้านตรวจ (`partner.product.review`): ส่งกลับแก้ / ไม่รับ / รับ = หน้าเว็บสร้างสินค้าใน master-data ด้วยสิทธิ์ผู้ใช้เอง (`product.manage`) แล้วผูกรหัส — partner ตรวจกับ master ว่ามีสินค้านั้นจริง · **เอกสาร/สัญญา** ต่อบริษัท (ที่เก็บอย่างเดียว ไม่มีเตือนวันหมด, หลายฉบับ, ร้านซ่อนได้) · กระดิ่งร้าน `partner_product`, `partner_doc`
- [ ] ช่วงถัดไป (ยังไม่ทำ): ยาเปลี่ยน (R19-V2), ข้อมูลการขายตามสิทธิ์ (V1), เป้ายอดขาย (T1), เช่าพื้นที่ (R1), ค่าเชียร์ (รอ Q-0350), กระดิ่งของผู้แทน, รูปนามบัตร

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

ตารางนัด ฝั่งผู้แทน (cookie)

| Endpoint | ทำอะไร |
|---|---|
| `GET /rep/appt/slots?from&to[&hostId]` | ผู้รับนัดที่เปิด + ช่องว่าง (≤ 62 วัน · ตัดช่องที่จองแล้ว/ก่อนเวลาขั้นต่ำ/เกินวันล่วงหน้า — ไม่เห็นนัดของคนอื่น) + ค่าตั้ง |
| `POST /rep/appt {hostId, repId, startAt, topic, note?}` | จอง = `approved` ทันที · repId ต้องเป็นเซลล์ที่บัญชีผูก · startAt ต้องตรงช่องของช่วงว่างที่เปิด · กันจองซ้อนด้วย advisory lock ต่อผู้รับนัด + unique index (host_id, start_at) ของนัดที่ไม่ยกเลิก |
| `GET /rep/appt/mine` | นัดของบัญชี (60 วันล่าสุด + ที่มีแจ้งเตือนค้าง) |
| `POST /rep/appt/:id/cancel {reason}` · `POST /rep/appt/:id/ack` | ยกเลิก (ก่อนถึงเวลา, ต้องมีเหตุผล) · รับทราบการเปลี่ยนจากร้าน |

`GET /rep/dashboard` คืน `appointments: {upcoming, notices}` และ `productProposals: {submitted, needsChange, approved, notices}` เพิ่ม

สินค้าใหม่ / เอกสาร / ไฟล์ ฝั่งผู้แทน (cookie, `src/proposals.ts`)

| Endpoint | ทำอะไร |
|---|---|
| `POST /rep/files` (multipart `file`) · `GET /rep/files/:id` | อัปโหลด (ตรวจชนิดจากเนื้อไฟล์ jpeg/png/webp/pdf, ≤ 10 MB, ≤ 60 ไฟล์/วัน/คน) → ยังไม่ผูก · ดูได้: ไฟล์ที่ตัวเองอัปยังไม่ผูก, ไฟล์ในข้อเสนอของตัวเอง, ไฟล์เอกสารที่เปิดอยู่ของบริษัทที่ผูก |
| `GET /rep/product-proposals` · `POST /rep/product-proposals {repId, data, fileIds}` | ข้อเสนอของบัญชี · ส่งใหม่ (ตรวจ/ทำความสะอาดด้วย `cleanProposal` ใน `src/proposal-rules.ts`) |
| `POST /rep/product-proposals/:id {version, data, fileIds, keepFileIds}` · `…/:id/withdraw` · `…/:id/ack` | แก้แล้วส่งใหม่ (เฉพาะ submitted/needs_change, version กันชน) · ถอน · รับทราบข้อความร้าน |
| `GET /rep/documents` · `POST /rep/documents {repId, kind, title, docNo?, startDate?, endDate?, note?, fileIds}` · `POST /rep/documents/:id/files {fileIds}` | เอกสารของบริษัทที่ผูก (+ `kinds`) · แนบใหม่ (ต้องมีไฟล์) · แนบฉบับใหม่ |

ฝั่งร้าน (token core + สิทธิ์ใน `src/permissions.catalog.ts`)

| Endpoint | สิทธิ์ | ทำอะไร |
|---|---|---|
| `GET /accounts?q&status&supplierId`, `GET /accounts/:id` | partner.view | รายการ / บัญชีเดียว + ลิงก์ที่ออก + ประวัติ (บัญชี + การกระทำของผู้แทน) |
| `POST /accounts {username, displayName, phone?, lineId?, email?, territory?, note?, repIds}` · `PATCH /accounts/:id` · `POST /accounts/:id/reps {repIds}` | partner.account.manage | สร้าง (สถานะ invited) / แก้ / ผูกเซลล์ชุดใหม่ (ตรวจกับ purchasing `internal/reps/resolve` — เซลล์ปิด/ไม่พบ/ผูกบัญชีอื่นแล้ว = 400) |
| `POST /accounts/:id/invite` | partner.account.manage | ลิงก์ตั้งรหัสผ่าน → `{path: "/partner/set-password#<token>", expiresAt}` (token แสดงครั้งเดียว) |
| `POST /accounts/:id/status {disabled, reason}` · `POST /accounts/:id/logout-all` | partner.account.manage | ปิด (ต้องมีเหตุผล, ยกเลิกลิงก์ค้าง) / เปิด · ออกทุกเครื่อง + ปลดล็อก |
| `GET /announcements`, `GET /announcements/:id/reads` | partner.view | ประกาศ + จำนวน/รายชื่อคนอ่าน |
| `GET /appt/hosts` · `POST /appt/hosts {displayName, username?, defaultLocation?, note?}` · `PATCH /appt/hosts/:id {…, active}` | view · manage | ผู้รับนัด — `username` (ผู้ใช้ core) = คนนั้นจัดการช่วงว่าง/นัดของตัวเองได้แม้ไม่มี manage |
| `GET /appt/calendar?from&to[&hostId][&cancelled=1]` | partner.appointment.view | ช่วงว่าง (`freeSlots`, `booked`) + นัด + ค่าตั้ง |
| `GET /appt/appointments/:id` · `GET /appt/free?hostId&from&to` | partner.appointment.view | นัด + ประวัติ · ช่องว่าง (ไม่ตัดเวลาขั้นต่ำ — ใช้ตอนเลื่อน) |
| `POST /appt/windows {hostId, date, start, end, slotMinutes, location?, note?, repeatWeeks?}` · `POST /appt/windows/:id/cancel {series?}` | view + เป็นผู้รับนัดนั้น หรือ manage | ลงช่วงว่าง (ห้ามทับ, ห้ามย้อนหลัง, ทำซ้ำ ≤ 26 สัปดาห์) · ปิด (ต้องไม่มีนัดค้างในช่วง) |
| `POST /appt/appointments/:id/reschedule {date, start, minutes?, hostId?, location?, reason?}` · `…/cancel {reason}` · `…/result {status: done\|no_show, note?}` | view + เป็นผู้รับนัดนั้น หรือ manage | เลื่อน (ห้ามทับนัดอื่น, เวลาเองได้) / ยกเลิก → `rep_notice` ให้ผู้แทนเห็น · บันทึกผลหลังถึงเวลา |
| `POST /appt/seen {ids}` | partner.appointment.view | รับทราบนัดใหม่/ผู้แทนยกเลิก (ล้าง `staff_notice` → กระดิ่งหาย) |
| `GET /appt/settings` · `PUT /appt/settings {maxAdvanceDays, minLeadHours}` | view · manage | ค่าตั้งการจอง |
| `GET /internal/alerts` (x-internal-key) | — | ให้ notify: `partner_appt` (รอรับทราบ ต่อผู้รับนัด), `partner_appt_today`, `partner_product` (ข้อเสนอรอตรวจ), `partner_doc` (เอกสารใหม่จากผู้แทนยังไม่รับทราบ) — ต้องใส่ `partner=` ใน `PEER_URLS` ของ notify |
| `GET /product-proposals?status=open\|all\|<status>&q` · `GET /product-proposals/:id` | partner.view | คิว + จำนวนต่อสถานะ · รายละเอียด + ไฟล์ + ประวัติ |
| `POST /product-proposals/:id/return {version, note}` · `…/reject {version, note}` | partner.product.review | ส่งกลับแก้ / ไม่รับ (ต้องมีเหตุผล → `rep_notice`) |
| `POST /product-proposals/:id/approve {productId, note?}` | partner.product.review | รับ — ตรวจ `productId` กับ master-data `POST internal/products` (ต้องมี `master=` ใน `PEER_URLS`) แล้วเก็บรหัสสินค้า |
| `GET /files/:id` · `POST /files` | partner.view · partner.document.manage | ดูไฟล์ใดก็ได้ · ร้านอัปโหลดเอง |
| `GET /documents?supplierId&kind&q&inactive=1` · `POST /documents {supplierId, …, fileIds}` · `PATCH /documents/:id {…, active}` · `POST /documents/:id/files` · `POST /documents/seen {ids}` | view · document.manage (seen = view) | เอกสาร/สัญญา — ชื่อบริษัทจาก purchasing `internal/suppliers/resolve` |
| `POST /announcements {title, body, supplierIds?, pinned?, startsAt?, endsAt?}`, `PATCH /announcements/:id {…, active}` | partner.announcement.manage | เขียน/แก้/ปิด — `supplierIds` ว่าง = ทุกบริษัท |

ที่ purchasing: `POST internal/suppliers/resolve {ids}` (ช่วงที่ 3) · `PATCH /departments/:id {parentId, name, active}` (supplier.manage — แม่ต้องบริษัทเดียวกัน ห้ามวน, trigger `department_parent_guard` ตรวจซ้ำ), `POST internal/rep-sessions`, `POST internal/reps/resolve` · ลิงก์เซลล์ที่ปิดใช้งานแล้วเปิดไม่ได้

## ฐานข้อมูล

- `rep_account` (CHECK status, username `^[a-z0-9._-]{3,60}$`), `rep_account_rep` (unique purchasing_rep_id), `rep_invite` (sha256), `announcement`, `announcement_read` (append-only), `app_setting`, `audit_log` (append-only) — migration `20261231100000_init_partner`
- ตารางนัด (migration `20261231200000_appointments`): `appt_host` (unique username), `appt_window` (CHECK เวลา, slot 5–480 นาที, `series_id` = ทำซ้ำรายสัปดาห์), `appointment` (CHECK status approved/cancelled/done/no_show, unique (host_id, start_at) WHERE status <> 'cancelled', `rep_notice`/`staff_notice` = แจ้งเตือนค้างแต่ละฝั่ง) · เวลาเป็นเวลาไทย (UTC+7) — กฎแบ่งช่องอยู่ `src/appt-rules.ts` (มี unit test) · ประวัติทุกการกระทำลง `audit_log` entity `APPOINTMENT`/`APPT_HOST`
- สินค้าใหม่/เอกสาร (migration `20261231300000_proposals_documents`): `product_proposal` (`data` JSON, CHECK status submitted/needs_change/approved/rejected/withdrawn, approved ต้องมี `master_product_id`, `version`), `partner_document` (CHECK kind/source/วันที่), `stored_file` (CHECK เจ้าของ 1 อย่าง, ชนิดไฟล์, ≤ 10 MB) · ไฟล์เก็บที่ `UPLOAD_DIR/partner/YYYY-MM/<id>.<ext>` (ค่าเริ่ม `./uploads` — **บน server ต้อง mount volume** ไม่งั้นไฟล์หายตอนเปลี่ยน container)
- ไม่มี FK ข้าม schema: เซลล์อ้าง id ของ purchasing (เก็บชื่อบริษัท/แผนกไว้แสดง — ค่าจริงอ่านจาก purchasing)

## Dev commands (จากโฟลเดอร์นี้)

```bash
ln -s ../finance/node_modules node_modules   # dependency ชุดเดียวกัน (เครื่อง dev)
npm run generate && npm test && npx nest build
# ครั้งแรก: ../../../tools/dev-db/setup-services.sh (สร้าง user + .env + migrate)
set -a && . ./.env && set +a && node dist/main
set -a && . ./.env && set +a && node test/e2e-partner.mjs   # ต้องเปิด purchasing (4200) + master-data (4600, `MASTER_URL`) ด้วย — 118 ข้อ (รวมตารางนัด สินค้าใหม่ เอกสาร) · `.env` ต้องมี `master=` ใน `PEER_URLS` · ผู้รับนัดทดสอบ = `PARTNER_E2E_HOST` (ค่าเริ่ม su; ถ้ามีสิทธิ์จัดการ ข้อห้ามสิทธิ์ 3 ข้อจะข้าม — UAT ใช้ patiphanp = 76 ข้อ)
```

## Docker

`docker build -f services/partner/Dockerfile -t sangthong-partner .` — รันจาก root ของ repo; image ไม่รัน migrate เอง · nginx: `/svc/partner/` → `127.0.0.1:5200/api/partner/` (ปิด `/internal/`) · ⚠️ production: สร้าง user/migrate/ตั้ง `PARTNER_JWT_SECRET` ผู้ใช้ทำเองตาม runbook
