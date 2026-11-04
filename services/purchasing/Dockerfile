# purchasing — build จาก root ของ repo เสมอ (หัวข้อ Docker build & deploy ใน CLAUDE.md ที่ root)
#   docker build -f services/purchasing/Dockerfile -t sangthong-purchasing .
# Prisma client generate ไปที่ generated/prisma (นอก src) — ต้อง copy ไป stage สุดท้ายด้วย
# image ไม่รัน migrate เอง: migrate ทำแยกโดยผู้ดูแล (ห้ามรันอัตโนมัติบน production)

FROM node:20 AS builder
WORKDIR /app
COPY services/purchasing/package*.json ./
RUN npm ci
COPY services/purchasing ./
RUN npm run generate && npm run build && npm prune --omit=dev

FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache tzdata openssl
ENV TZ=Asia/Bangkok NODE_ENV=production PORT=4200
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/generated ./generated
COPY --from=builder /app/dist ./dist
USER node
EXPOSE 4200
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:4200/api/purchasing/health || exit 1
CMD ["node", "dist/main"]
