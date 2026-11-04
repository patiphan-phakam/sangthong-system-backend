# sangthong-system-backend

คู่มือสำหรับ AI/Developer ที่เข้ามาทำงานในโปรเจกต์นี้ — อ่านไฟล์นี้ก่อนเริ่มงานทุกครั้ง

## สารบัญ

- [⚠️ Production Database — อ่านก่อนทำอะไรทั้งหมด](#️-คำเตือน-เชื่อมต่อ-production-database)
- [กฎการดูแลเอกสาร (สำคัญ — อ่านก่อนแก้โค้ด)](#กฎการดูแลเอกสาร-สำคัญ--อ่านก่อนแก้โค้ด)
- [สถาปัตยกรรมโปรเจกต์](#สถาปัตยกรรมโปรเจกต์)
- [Service: core](#service-core)
- [Service: membersoft-bridge](#service-membersoft-bridge)
- [Shared: libs/prisma](#shared-libsprisma)
- [Docker build & deploy](#docker-build--deploy)
- [CI/CD: Release & Auto Deploy](#cicd-release--auto-deploy)
- [ปัญหาที่เจอบ่อย](#ปัญหาที่เจอบ่อย)

---

## กฎการดูแลเอกสาร (สำคัญ — อ่านก่อนแก้โค้ด)

เมื่อทำการเปลี่ยนแปลงอะไรก็ตามที่กระทบสิ่งที่เอกสารเหล่านี้อธิบายไว้ **ต้องอัปเดต `.md` ที่เกี่ยวข้องทุกไฟล์ในรอบเดียวกัน** ไม่ปล่อยให้เอกสารตกยุค ตัวอย่างการเปลี่ยนแปลงที่ต้อง sync เอกสาร:

| เปลี่ยนอะไร | ต้องอัปเดตไฟล์ไหน |
|---|---|
| เพิ่ม service ใหม่ใน `services/<ชื่อ>` | สร้าง `services/<ชื่อ>/CLAUDE.md` + เพิ่มลิงก์ในหัวข้อ "สถาปัตยกรรมโปรเจกต์" และ "Service: core" ของไฟล์นี้ |
| แก้ `libs/prisma/schema.prisma` (เพิ่ม/ลบ/เปลี่ยนชื่อ model, field) | เช็คว่า workaround เรื่อง Prisma client sync ใน [`services/core/CLAUDE.md`](services/core/CLAUDE.md#ปัญหาที่เจอบ่อย) ยังใช้ได้จริง ถ้าวิธีแก้เปลี่ยน (เช่นทำ workspaces/output path แล้ว) ต้องแก้เนื้อหาตรงนั้นด้วย |
| เปลี่ยนคำสั่ง dev/build/start หรือ script ใน `package.json` ของ service ใดๆ | อัปเดตหัวข้อ "Dev commands" ใน `services/<ชื่อ>/CLAUDE.md` ของ service นั้น |
| เปลี่ยนการเชื่อมต่อ database (เช่นย้ายจาก prod ไป staging, เปลี่ยนวิธีตั้งค่า `DATABASE_URL`) | อัปเดตหัวข้อ "⚠️ Production Database" ในไฟล์นี้ทันที — ห้ามปล่อยให้คำเตือนผิดจากความจริง |
| ย้าย/รวม/แยกโครงสร้างโฟลเดอร์ (เช่น ย้าย `libs/prisma` ไปที่อื่น) | อัปเดตหัวข้อ "สถาปัตยกรรมโปรเจกต์" และ path ทุกจุดที่อ้างอิงถึงโฟลเดอร์นั้น รวมถึง path ใน `Dockerfile` และหัวข้อ "Docker build & deploy" |
| เจอ/แก้ปัญหาใหม่ที่คนอื่นน่าจะเจอซ้ำ | เพิ่มเข้า "ปัญหาที่เจอบ่อย" ของไฟล์ที่เกี่ยวข้อง (root ถ้ากระทบทุก service, per-service ถ้าเฉพาะตัว) |

หลักการ: ก่อนบอกว่างานเสร็จ ให้ถามตัวเองว่า "ถ้า AI/คนอื่นมาอ่าน `.md` พวกนี้ตอนนี้ จะยังเข้าใจโปรเจกต์ถูกต้องไหม" ถ้าไม่ใช่ ให้แก้เอกสารก่อนจบงาน

---

## ⚠️ คำเตือน: เชื่อมต่อ Production Database

โปรเจกต์นี้ (และ service `services/core`) **เชื่อมต่อกับฐานข้อมูล production จริง** ผ่าน `DATABASE_URL` ไม่ใช่ dev/staging database

### กฎที่ต้องทำตามทุกครั้ง

ก่อนรันคำสั่งหรือแก้โค้ดที่มีผลต่อฐานข้อมูล **ต้องถามผู้ใช้และรอการยืนยันก่อนทุกครั้ง** ห้ามรันเองโดยไม่ถาม รวมถึงแต่ไม่จำกัดเพียง:

- `prisma migrate` / `prisma db push` (แก้ schema ของ DB จริง)
- `npm run db:seed`
- โค้ดหรือสคริปต์ที่เรียก `create`, `update`, `delete`, `deleteMany`, `updateMany`, `truncate`
- การรันแอปแล้วยิง request ที่มีผลเปลี่ยนแปลงข้อมูลจริง (POST/PATCH/DELETE ผ่าน API)
- การแก้ไข `.env` / `DATABASE_URL` หรือ config การเชื่อมต่อ DB

### ทำได้โดยไม่ต้องถาม (ความเสี่ยงต่ำ)

- `npm run generate` (prisma generate — แค่ generate type, ไม่แตะข้อมูล)
- อ่านโค้ด, แก้ไฟล์ source, รัน `npm run dev` เพื่อเช็ค compile error
- Query แบบอ่านอย่างเดียว (`findMany`, `findFirst`) เพื่อ debug — แต่ถ้าไม่แน่ใจให้ถามก่อน

### หมายเหตุ

อย่าอนุมานจากชื่อโฟลเดอร์/สคริปต์ว่าเป็น "dev" แล้วปลอดภัย — ให้เช็ค `DATABASE_URL` จริงก่อนเสมอถ้าไม่แน่ใจ

---

## สถาปัตยกรรมโปรเจกต์

โปรเจกต์นี้ออกแบบเป็น **หลาย service แยกกัน** (แต่ละตัวรันและ deploy อิสระ) อยู่ภายใต้ `services/*` **ไม่ได้รวมเป็น monorepo ที่ build/run พร้อมกันตัวเดียว** — แต่ละ service มี `package.json`, `node_modules`, `nest-cli.json` ของตัวเอง

```
sangthong-system-backend/
├── Dockerfile             # Dockerfile ของ core (ยังอยู่ที่ root) — build ได้จาก root เท่านั้น (ดูหัวข้อ Docker build & deploy)
├── libs/
│   └── prisma/           # schema.prisma ที่ใช้ร่วมกันทุก service (ดูหัวข้อ libs/prisma ด้านล่าง)
└── services/
    ├── core/              # service แรก — จุดเริ่มต้นของโปรเจกต์ (port 4000)
    ├── membersoft-bridge/ # ช่องให้ MemberSoft เรียกตรง (GET อย่างเดียว) — มี Dockerfile ของตัวเอง (port 4100)
    ├── purchasing/        # ผู้ขาย PO รับสินค้า ตีกลับ — schema purchasing (port 4200)
    ├── inventory/         # คลัง ล็อต สต๊อก ต้นทุน บาร์โค้ด — schema inventory (port 4300)
    └── finance/           # เจ้าหนี้ จ่ายเงิน CN บริษัท งบ — schema finance (port 4400)
```

**สถานะปัจจุบัน:** มี 5 service — `services/core` (จุดเริ่มต้นของระบบ), `services/membersoft-bridge` (เพิ่ม 2026-10-07) และ `purchasing` / `inventory` / `finance` (เพิ่ม 2026-11-04 ยังไม่ deploy) — ให้ถือว่าแต่ละตัวเป็นแอปอิสระ ไม่ import ข้ามกันโดยตรง (ยกเว้นผ่าน `libs/` ที่แชร์กันตั้งใจ เช่น `libs/prisma`)

---

## Service: core

`services/core` — NestJS backend หลัก, path: `sangthong-system-backend/services/core`, **service แรก (จุดเริ่มต้นของระบบ)**

รายละเอียดเฉพาะของ service นี้ (dev commands, โครงสร้างโมดูล, Prisma quirk) ย้ายไปอยู่ที่ **[`services/core/CLAUDE.md`](services/core/CLAUDE.md)** แล้ว — เข้าไปอ่านต่อที่นั่น

เมื่อมี service ใหม่เพิ่มใน `services/<ชื่อ>` ในอนาคต ให้สร้าง `services/<ชื่อ>/CLAUDE.md` แยกในลักษณะเดียวกัน แล้วเพิ่มลิงก์ไว้ในหัวข้อนี้

---

## Service: membersoft-bridge

`services/membersoft-bridge` — ช่องรับส่งข้อมูลที่ MemberSoft (FoxPro) เรียกตรง ไม่ผ่าน ecommerce, ใช้ GET อย่างเดียว, path `/api/bridge/*`, port 4100, ใช้ Prisma schema ของตัวเองใน PostgreSQL schema `bridge` (ไม่ใช่ `libs/prisma`) — รายละเอียด (ข้อจำกัดของ MemberSoft, ความปลอดภัยของ key, dev commands, setup nginx) อยู่ที่ **[`services/membersoft-bridge/CLAUDE.md`](services/membersoft-bridge/CLAUDE.md)**

ช่องเดิมที่ ecommerce ยิงเข้า core (`/api/bill/vender`, `/api/venders/*`) **ไม่ได้ย้ายมาที่นี่** และยังไม่แก้ในรอบนี้ (สั่งไว้ 2026-10-07)

## Service: purchasing / inventory / finance (เพิ่ม 2026-11-04 — ยังไม่ deploy)

ระบบจัดซื้อ-รับสินค้า-เจ้าหนี้ แยก schema ของตัวเอง ไม่แตะ `public`, คุยกันด้วยเหตุการณ์ (outbox ใน purchasing → `POST /api/<service>/internal/events`) — รายละเอียดที่ [`services/purchasing/CLAUDE.md`](services/purchasing/CLAUDE.md), [`services/inventory/CLAUDE.md`](services/inventory/CLAUDE.md), [`services/finance/CLAUDE.md`](services/finance/CLAUDE.md); มี Dockerfile + CI ตรวจอย่างเดียว ยังไม่มี workflow deploy (ยังไม่ขึ้น production)

---

## Shared: libs/prisma

`libs/prisma/schema.prisma` คือ Prisma schema กลางที่ตั้งใจให้ทุก service ใช้ร่วมกัน (อ้างอิงผ่าน `"prisma": { "schema": "../../libs/prisma/schema.prisma" }` ใน `package.json` ของแต่ละ service)

- แก้ schema ที่ไฟล์นี้ไฟล์เดียว ไม่ต้องซ้ำในแต่ละ service
- `libs/prisma` มี `package.json`/`node_modules` ของตัวเอง (ติดตั้ง `@prisma/client` + `prisma` แยกต่างหาก) — นี่คือจุดที่ทำให้เกิดปัญหา client ไม่ sync กับ service ดูหัวข้อถัดไป

---

## Docker build & deploy

มี `Dockerfile` เดียวอยู่ที่ **root** ของ repo นี้เท่านั้น (`sangthong-system-backend/Dockerfile`) — **ห้ามสร้าง Dockerfile ซ้ำใน `services/core` อีก** (เคยมีมาก่อนแล้วลบทิ้ง เพราะพังเสมอ ดูเหตุผลด้านล่าง)

### ต้อง build จาก root เท่านั้น (context ต้องเป็น root)

```bash
# รันจาก root ของ repo (sangthong-system-backend/)
npm run docker:buildx   # docker build -f Dockerfile .
npm run docker:image    # docker save เป็น .tar
npm run docker:all      # build + save .tar ในคำสั่งเดียว
```

**เหตุผลที่ต้อง build จาก root:** `Dockerfile` มีคำสั่ง `COPY services/core ...` และ `COPY libs/prisma ...` ซึ่งเป็นสอง path ที่อยู่คนละโฟลเดอร์ย่อยของ root — Docker **ห้าม COPY ไฟล์ที่อยู่นอก build context** เด็ดขาด (แม้จะใช้ `../` ก็ทำไม่ได้ จะ error `forbidden path outside the build context` หรือ `not found`) ดังนั้น build context ต้อง "ครอบ" ทั้ง `services/core` และ `libs/prisma` พร้อมกัน ซึ่งทำได้จากตำแหน่ง root เท่านั้น — **ถ้า build จากใน `services/core` (context = `services/core`) จะ copy `libs/prisma` ไม่ได้เสมอ เพราะมันอยู่นอก context**

`.dockerignore` ที่ root กันไม่ให้ context ลาก `node_modules`, `dist`, `uploads`, `.env`, `.git` เข้าไปโดยไม่จำเป็น (ลด build time และไม่ให้ `.env` ที่มี prod `DATABASE_URL` หลุดเข้าไปใน build layer โดยไม่จำเป็น — ดูคำเตือน prod DB ด้านบน)

### membersoft-bridge มี Dockerfile ของตัวเองแล้ว

`services/membersoft-bridge/Dockerfile` ทำตามแนวทางด้านล่าง (Dockerfile อยู่ใน service, build จาก root ด้วย `-f`): `docker build -f services/membersoft-bridge/Dockerfile -t sangthong-membersoft-bridge .` — Dockerfile ที่ root ยังเป็นของ core ตามเดิม (ยังไม่ย้ายไป `services/core/Dockerfile` เพื่อไม่ให้กระทบ CI ของ core)

### purchasing / inventory / finance มี Dockerfile ของตัวเอง

`services/<ชื่อ>/Dockerfile` แบบเดียวกับ bridge — build จาก root: `docker build -f services/purchasing/Dockerfile -t sangthong-purchasing .` (ใช้ Node 20; copy `generated/prisma` ไป stage สุดท้ายด้วย เพราะ client อยู่นอก `node_modules`) — image **ไม่รัน migrate เอง**

### ⚠️ Dockerfile นี้ hardcode ไว้เฉพาะ `services/core` — ยังไม่รองรับหลาย service

`COPY services/core ...`, ชื่อ image, และ port (`4000`) ผูกกับ core ตัวเดียวตรงๆ **เมื่อมี service ที่สองเกิดขึ้นจริงในอนาคต (`services/<ชื่อ>`) ห้ามพยายามยัดเข้า Dockerfile เดียวนี้** ให้เปลี่ยนแนวทางเป็น:

1. ย้าย Dockerfile กลับไปอยู่ **ในแต่ละ service** แทน (`services/core/Dockerfile`, `services/<ชื่อ>/Dockerfile`) — เพื่อให้แต่ละ service เป็นเจ้าของ Dockerfile ตัวเอง deploy อิสระตามที่ระบุไว้ในหัวข้อ "สถาปัตยกรรมโปรเจกต์"
2. แต่ **ยังต้อง build จาก root context เสมอ** ผ่าน `docker build -f services/<ชื่อ>/Dockerfile -t <image> .` (รันจาก root) — ห้ามเปลี่ยนกลับไป build จากใน service folder เด็ดขาด เพราะจะเจอปัญหา `libs/prisma` อยู่นอก context แบบเดียวกับที่เคยแก้ไปแล้ว (ดูเหตุผลด้านบน)
3. ย้าย `docker:*` scripts จาก root `package.json` กลับไปที่ `package.json` ของแต่ละ service (แต่ตัว build command ยังต้องระบุ `-f` ให้ชี้ path ไปยัง Dockerfile ของ service นั้น และรันจาก root)

### Deploy .tar ขึ้น server (manual / fallback)

`docker save` ได้ไฟล์ `.tar` แล้ว โหลดขึ้น server ด้วย `docker load -i <ไฟล์>.tar` แล้ว `docker run` ตามปกติ — ตัว image ไม่มี `.env` ติดไปด้วย (ไม่ได้ COPY `.env` เข้า final stage) ต้อง set `DATABASE_URL` และ env อื่นๆ ผ่าน `docker run -e ...` หรือ env file ตอนรันบน server เอง

วิธีนี้ยังใช้ได้อยู่เป็น fallback (เช่น GHCR ล่ม หรือ deploy ครั้งแรกที่ยังไม่ตั้ง CI/CD) แต่การ deploy ปกติทุกครั้งให้ใช้ [CI/CD](#cicd-release--auto-deploy) ด้านล่างแทน

---

## CI/CD: Release & Auto Deploy

Workflow อยู่ที่ [`.github/workflows/release-deploy.yml`](.github/workflows/release-deploy.yml) — **trigger ด้วย git tag รูปแบบ `vX.Y.Z` เท่านั้น** ไม่ได้ auto deploy ทุก push เข้า `main` (ตัดสินใจแล้วเพราะ service นี้ต่อกับ prod DB จริง — ดูคำเตือนด้านบน)

### วิธี release

```bash
git tag v1.2.0
git push origin v1.2.0
# หรือให้ npm bump เวอร์ชันใน package.json ให้อัตโนมัติ:
npm version patch   # หรือ minor / major
git push --follow-tags
```

Push tag แล้ว workflow จะรันเอง 2 job:

1. **`build-push`** — build image จาก root `Dockerfile` (context = root ตามหัวข้อด้านบน) แล้ว push ขึ้น `ghcr.io/<owner>/sangthong-core` ด้วย tag ทั้ง `vX.Y.Z` และ `latest`
2. **`deploy`** — ผูกกับ GitHub Environment ชื่อ `production` ซึ่งมี **required reviewers** ตั้งไว้ → job จะ**ค้างรอ approve ใน tab Actions ก่อนเสมอ** ถึงจะ SSH เข้า server จริงเพื่อ `docker pull` + restart container — นี่คือ gate ที่ทดแทนการยืนยันด้วยมือแบบเดิม

### ⚠️ Setup ครั้งแรก (ต้องทำเองผ่าน GitHub UI/server เพราะต้องใช้ credential จริง — Claude ไม่มีสิทธิ์เข้าถึง)

1. **GitHub Environment**: repo → Settings → Environments → New environment ชื่อ `production` → ตั้ง Required reviewers เป็น account ที่ควร approve ก่อน deploy จริงทุกครั้ง
2. **Workflow permissions**: repo → Settings → Actions → General → Workflow permissions → เลือก "Read and write permissions" (ไม่งั้น `GITHUB_TOKEN` จะ push ขึ้น GHCR ไม่ได้)
3. **GHCR access ฝั่ง server**: package จะเป็น private โดย default — บน server ต้อง `docker login ghcr.io -u <username> -p <PAT ที่มี scope read:packages>` ครั้งเดียว (เก็บ credential ไว้ใน `~/.docker/config.json`)
4. **SSH deploy key**: สร้าง keypair แยกสำหรับ deploy (`ssh-keygen -t ed25519 -f deploy_key -N ""`) เอา public key ไปใส่ `~/.ssh/authorized_keys` ของ user บน server แล้วเอา **private key** ไปเก็บเป็น GitHub secret
5. **GitHub secrets** (repo → Settings → Secrets and variables → Actions): `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (private key จากข้อ 4), `DEPLOY_PORT` (ไม่ใส่ = ใช้ 22)
6. **บน server**: ต้องมีไฟล์ env จริงอยู่ที่ `/opt/sangthong-core/.env` (path นี้ hardcode ไว้ใน workflow — ถ้า path จริงบน server ไม่ตรงต้องแก้ใน `release-deploy.yml` ให้ตรงกับของจริง) มี `DATABASE_URL` ครบตามที่ service ต้องใช้

### ข้อจำกัดปัจจุบัน (เหมือนกับ Dockerfile เอง)

Workflow นี้ build/deploy เฉพาะ `services/core` (ชื่อ container hardcode เป็น `sangthong-core`, port `4000`)

### membersoft-bridge

Workflow แยก [`.github/workflows/release-deploy-bridge.yml`](.github/workflows/release-deploy-bridge.yml) — trigger ด้วย tag **`bridge-vX.Y.Z`** (ไม่ match `v*.*.*` ของ core), รัน `npm test` ก่อน build, push `ghcr.io/<owner>/sangthong-membersoft-bridge`, deploy container `sangthong-membersoft-bridge` ผูก `127.0.0.1:4100` ด้วย env file `/opt/sangthong-membersoft-bridge/.env` ผ่าน environment `production` เดียวกัน — setup บน server (env file + nginx location) ดู [`services/membersoft-bridge/CLAUDE.md`](services/membersoft-bridge/CLAUDE.md#build--deploy)

### purchasing / inventory / finance — CI ตรวจอย่างเดียว ไม่ deploy

[`.github/workflows/ci-purchasing-inventory-finance.yml`](.github/workflows/ci-purchasing-inventory-finance.yml) รันบน PR / push เข้า `main` ที่แก้ 3 service นี้:

1. **unit** (ทีละ service) — `npm ci`, generate, `tsc --noEmit`, `npm test`, build
2. **e2e** — Postgres ชั่วคราวใน job (ถูกทิ้งเมื่อจบ ไม่ใช่ DB จริง) → สร้าง DB user ตาม `scripts/db/create-*-user.sql` → `migrate deploy` → เปิด 3 service → รัน [`services/purchasing/test/e2e-flow.mjs`](services/purchasing/test/e2e-flow.mjs) + ตรวจ trigger append-only + outbox ไม่ค้าง
3. **docker** — build image จาก root context (ไม่ push) แล้วเช็คว่า image เริ่มได้

**ไม่มี job push image / deploy** — ผู้ใช้สั่งไว้ 2026-11-04 ว่ายังไม่ขึ้น production; workflow release/deploy ของ 3 service ทำเมื่อผู้ใช้สั่งเท่านั้น

---

## ปัญหาที่เจอบ่อย

### Prisma Client ไม่ sync กับ schema (compile error TS2724 / TS2339 / TS2353 จำนวนมากตอน `npm run dev`)

เกิดจาก `libs/prisma` มี `node_modules/@prisma/client` ของตัวเองแยกจาก `services/core/node_modules/@prisma/client` ทำให้ `npm run generate` อัปเดตแค่ชุดที่ core ไม่ได้ใช้จริง — วิธีแก้แบบละเอียดพร้อมคำสั่งอยู่ที่ [`services/core/CLAUDE.md`](services/core/CLAUDE.md#ปัญหาที่เจอบ่อย)

**วิธีแก้ถาวรที่ยังไม่ได้ทำ (ต้องคุยกับทีมก่อนแก้ เพราะกระทบทุก service ในอนาคต):** เพิ่ม `output` path ที่ชัดเจนใน `generator client { ... }` block ของ `schema.prisma`, หรือทำ npm workspaces ให้ `@prisma/client` ถูก hoist/symlink จุดเดียว
