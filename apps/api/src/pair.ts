// Random pairing. Usage: bun src/pair.ts seniors.csv juniors.csv [--force]
// Each CSV line: student_id[,name][,max_juniors]. max_juniors (default 1) only
// matters for seniors: each junior = one hint set the senior writes.
// Juniors are dealt in rounds over shuffled seniors still under capacity, so load stays balanced.
import { randomInt } from 'node:crypto';
import { sql, migrate } from './db';

type Row = { id: string; name: string; cap: number };

export function parse(text: string): Row[] {
  return text.split(/\r?\n/).map(l => {
    const c = l.indexOf(',');
    if (c < 0) return { id: l.trim(), name: '', cap: 1 };
    const rest = l.slice(c + 1).trim(), m = rest.match(/^(?:(.*),)?\s*([0-9]+)$/);
    return { id: l.slice(0, c).trim(), name: m ? (m[1] ?? '').trim() : rest, cap: m ? Number(m[2]) : 1 };
  }).filter(r => /^[0-9]{8,11}$/.test(r.id));
}

export function pair(seniors: Row[], juniors: Row[]) {
  const shuffle = <T>(a: T[]) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };
  const s = shuffle(seniors), j = shuffle(juniors), slots: Row[] = [];
  for (let round = 0; slots.length < j.length; round++) {
    const open = s.filter(x => x.cap > round);
    if (!open.length) throw new Error(`${j.length} juniors but seniors can only take ${slots.length}`);
    slots.push(...open);
  }
  return j.map((jr, i) => ({ junior: jr, senior: slots[i]! }));
}

if (import.meta.main) {
  const [sf, jf] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  if (!sf || !jf) { console.error('usage: bun src/pair.ts seniors.csv juniors.csv [--force]'); process.exit(1); }
  const seniors = parse(await Bun.file(sf).text()), juniors = parse(await Bun.file(jf).text());
  if (!seniors.length || !juniors.length) { console.error('empty seniors or juniors list'); process.exit(1); }
  const dup = juniors.find(j => seniors.some(s => s.id === j.id));
  if (dup) { console.error(`${dup.id} is in both lists`); process.exit(1); }

  await migrate();
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM pairs`;
  // Re-pairing wipes every hint already written; never do it by accident.
  if (n > 0 && !process.argv.includes('--force')) {
    console.error(`pairs already has ${n} rows. Re-pairing DELETES all hints. Add --force to proceed.`);
    process.exit(1);
  }
  let rows: ReturnType<typeof pair>;
  try { rows = pair(seniors, juniors); } catch (e) { console.error((e as Error).message); process.exit(1); }
  await sql.begin(async tx => {
    await tx`DELETE FROM pairs`;
    for (const { junior, senior } of rows)
      await tx`INSERT INTO pairs VALUES (${junior.id}, ${junior.name}, ${senior.id}, ${senior.name})`;
  });
  console.log(`paired ${rows.length} juniors with ${seniors.length} seniors`);
  process.exit(0);
}
