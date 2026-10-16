# ===== Build stage =====
FROM node:22-alpine AS build
WORKDIR /src

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ===== Runtime stage =====
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=build /src/dist ./dist
COPY appsettings.json ./
COPY wwwroot ./wwwroot

# Render injects $PORT; server binds to it (default 8080)
EXPOSE 8080

ENTRYPOINT ["node", "dist/Program.js"]
