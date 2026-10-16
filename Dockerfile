# ===== Build stage =====
FROM node:22-alpine AS build
WORKDIR /src

COPY package.json package-lock.json ./
RUN npm ci

COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN npm --prefix frontend ci
COPY frontend ./frontend
RUN npm run build:web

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
COPY --from=build /src/wwwroot ./wwwroot

# Render injects $PORT; server binds to it (default 8080)
EXPOSE 8080

ENTRYPOINT ["node", "dist/Program.js"]
