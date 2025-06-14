# Stage 1: Build the application
FROM node:18 AS builder

WORKDIR /app

# Copy package files from services/core
COPY services/core/package*.json ./

# Install dependencies
RUN npm install

# Copy the rest of the application files from services/core
COPY services/core ./
COPY libs/prisma ./prisma

# Generate Prisma client for specific binary targets
RUN npx prisma generate --schema=prisma/schema.prisma

# Build the application
RUN npm run build

# Stage 2: Create the production image
FROM node:18-alpine

WORKDIR /app

# Install OpenSSL for Prisma
RUN apk add --no-cache openssl tzdata

ENV TZ=Asia/Bangkok

# Copy only the necessary files from the build stage
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma

# Expose the port the app runs on
EXPOSE 4000

# Start the application
CMD ["node", "dist/main"]
