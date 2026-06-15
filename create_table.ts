import { db } from './src/db';
import { sql } from 'drizzle-orm';

async function run() {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS waitlist (id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, email varchar(255) NOT NULL UNIQUE, created_at timestamp DEFAULT now() NOT NULL);`);
  console.log('done');
  process.exit(0);
}
run();
