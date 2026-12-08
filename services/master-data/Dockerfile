# master-data — build จาก root ของ repo เสมอ (หัวข้อ Docker build & deploy ใน CLAUDE.md ที่ root)
#   docker build -f services/master-data/Dockerfile -t sangthong-master-data .
# Prisma client generate ไปที่ generated/prisma (นอก src) — ต้อง copy ไป stage สุดท้ายด้วย
# image ไม่รัน migrate เอง: migrate ทำแยกโดยผู้ดูแล (ห้ามรันอัตโนมัติบน production)

FROM node:20 AS builder
WORKDIR /app
COPY services/master-data/package*.json ./
RUN npm ci
COPY services/master-data ./
RUN npm run generate && npm run build && npm prune --omit=dev

FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache tzdata openssl
ENV TZ=Asia/Bangkok NODE_ENV=production PORT=4600
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/generated ./generated
COPY --from=builder /app/dist ./dist
USER node
EXPOSE 4600
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:4600/api/master/health || exit 1
CMD ["node", "dist/main"]
