import { defineConfig } from 'drizzle-kit';

// drizzle-kit is only used to draft DDL from the schema. The applied, versioned
// migrations (with hand-written down files) live in ./migrations — see README.md.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: process.env.DRIZZLE_OUT ?? './drizzle-draft',
});
