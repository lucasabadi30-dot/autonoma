import { customType, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Every table: app-generated uuid v7 id + created_at/updated_at (updated by trigger). */
export const idPk = () => uuid('id').primaryKey();
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const tstz = (name: string) => timestamp(name, { withTimezone: true });
