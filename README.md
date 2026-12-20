# Bilimora Fresh

A monorepo for the Bilimora vegetable store: a React storefront and a NestJS REST API.

## Project layout

- `client/` — React, Vite, TypeScript, Tailwind CSS, and shadcn/ui
- `server/` — NestJS REST API and Prisma ORM
- `docs/` — project documentation

The client and server are separate npm applications with independent lockfiles.

## Requirements

- Node.js 24 or later
- npm
- PostgreSQL

The current development environment was verified with Node.js 24.16.0, npm 12.0.0, and PostgreSQL 18.

## Local development

Create local environment files from the examples if they do not already exist. Keep `.env` files private and replace the database URL placeholder with credentials for a local PostgreSQL database.

In a PowerShell terminal:

```powershell
Set-Location .\server
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npx prisma generate
npm run start:dev
```

In a second terminal:

```powershell
Set-Location .\client
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm run dev
```

The API health endpoint is `GET http://localhost:3000/health`. The backend currently allows credentialed requests only from origins listed in `CORS_ORIGINS`.

The Prisma schema is at `server/prisma/schema.prisma`. Create the local database and configure `DATABASE_URL` before running migrations. Once models and migrations exist, use `npx prisma migrate dev` for local development.

## Production build and deployment settings

Build both applications from their own directories:

```powershell
Set-Location .\client
npm ci
npm run build

Set-Location ..\server
npm ci
npx prisma generate
npm run build
```

For Cloudflare Pages, use `client/` as the project root, `npm run build` as the build command, and `dist/` as the output directory. Set `VITE_API_URL` to the public API base URL; this is a build-time public setting, not a secret.

For AWS Lightsail, build the backend in `server/` with Node.js 24 or later. Set `NODE_ENV`, `PORT`, `DATABASE_URL`, and `CORS_ORIGINS` in the deployment environment. Set `CORS_ORIGINS` to the exact Cloudflare Pages origin(s), without a wildcard. After migrations have been committed, run `npx prisma migrate deploy` before starting the service with `npm run start:prod`. Keep database credentials in the host's environment configuration, never in Git.

This repository is prepared for deployment but has not been deployed. Before launch, configure the production database, add and apply migrations, set the real frontend/API origins, and review dependency audit findings.
