import { join } from 'node:path';
import { defineConfig } from 'prisma/config';

// Prisma CLI's own .env lookup only checks prisma/.env and cwd/.env — neither matches
// this monorepo's root-level .env (see apps/backend/src/app.module.ts for the same
// issue on the NestJS app side). Load it explicitly before Prisma reads DATABASE_URL.
process.loadEnvFile(join(__dirname, '../../.env'));

export default defineConfig({
  schema: 'prisma/schema.prisma',
});
