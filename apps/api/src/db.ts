import { SQL } from 'bun';

export const sql = new SQL(process.env.DATABASE_URL ?? 'postgres://codeline:codeline@localhost:5432/codeline');

// One junior has exactly one senior; a senior may have several juniors.
export async function migrate() {
  await sql`CREATE TABLE IF NOT EXISTS pairs (
    junior_id   text PRIMARY KEY,
    junior_name text NOT NULL DEFAULT '',
    senior_id   text NOT NULL,
    senior_name text NOT NULL DEFAULT ''
  )`;
  await sql`CREATE INDEX IF NOT EXISTS pairs_senior ON pairs (senior_id)`;
  await sql`CREATE TABLE IF NOT EXISTS hints (
    junior_id  text NOT NULL REFERENCES pairs (junior_id) ON DELETE CASCADE,
    idx        smallint NOT NULL CHECK (idx BETWEEN 0 AND 2),
    text       text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (junior_id, idx)
  )`;
  // R2 object key; when set the hint is an image and text is ''.
  await sql`ALTER TABLE hints ADD COLUMN IF NOT EXISTS image text`;
  // Placeholder slots get renamed to real junior ids; hints must follow.
  await sql`ALTER TABLE hints DROP CONSTRAINT IF EXISTS hints_junior_id_fkey,
    ADD CONSTRAINT hints_junior_id_fkey FOREIGN KEY (junior_id) REFERENCES pairs (junior_id) ON DELETE CASCADE ON UPDATE CASCADE`;
}
