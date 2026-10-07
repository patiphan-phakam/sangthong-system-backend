# membersoft-bridge — build จาก root ของ repo เสมอ (ตามหัวข้อ Docker build & deploy ใน CLAUDE.md ที่ root)
#   docker build -f services/membersoft-bridge/Dockerfile -t sangthong-membersoft-bridge .
# ใช้ Prisma schema ของตัวเอง (prisma/schema.prisma, schema `bridge`) ไม่ใช้ libs/prisma — generate ก่อน build

FROM node:18 AS builder
WORKDIR /app
COPY services/membersoft-bridge/package*.json ./
RUN npm ci
COPY services/membersoft-bridge ./
RUN npm run generate && npm run build && npm prune --omit=dev

FROM node:18-alpine
WORKDIR /app
RUN apk add --no-cache tzdata openssl
ENV TZ=Asia/Bangkok NODE_ENV=production PORT=4100
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:4100/api/bridge/health || exit 1
CMD ["node", "dist/main"]
