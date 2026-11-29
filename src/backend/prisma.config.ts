import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// CLI migrations can use a privileged connection separate from the runtime role.
// Keep generation/validation available in CI without database credentials.
const databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const canRunOffline = process.argv.some((argument) =>
  [
    'generate',
    'validate',
    'format',
    '--help',
    '-h',
    '--version',
    '-v',
  ].includes(argument),
);

if (!databaseUrl && !canRunOffline) {
  throw new Error(
    'Set DIRECT_URL or DATABASE_URL before running database commands',
  );
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
