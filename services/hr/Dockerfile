# hr — build จาก root ของ repo เสมอ (หัวข้อ Docker build & deploy ใน CLAUDE.md ที่ root)
#   docker build -f services/hr/Dockerfile -t sangthong-hr .
# Prisma client generate ไปที่ generated/prisma (นอก src) — ต้อง copy ไป stage สุดท้ายด้วย
# image ไม่รัน migrate เอง: migrate ทำแยกโดยผู้ดูแล (ห้ามรันอัตโนมัติบน production)

FROM node:20 AS builder
WORKDIR /app
COPY services/hr/package*.json ./
RUN npm ci
COPY services/hr ./
RUN npm run generate && npm run build && npm prune --omit=dev

FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache tzdata openssl
ENV TZ=Asia/Bangkok NODE_ENV=production PORT=5100
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/generated ./generated
COPY --from=builder /app/dist ./dist
# รูปหน้าตอนลงเวลา — บน server mount volume ทับ (-v /opt/sangthong-hr/photos:/data/photos)
RUN mkdir -p /data/photos && chown node:node /data/photos
ENV HR_PHOTO_DIR=/data/photos
USER node
EXPOSE 5100
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:5100/api/hr/health || exit 1
CMD ["node", "dist/main"]
