// Random pairing. Usage: bun src/pair.ts seniors.csv juniors.csv [--force]
// Junior list not out yet: `seniors.csv 70` reserves 70 placeholder slots so seniors
// can write hints now; later `--assign juniors.csv` deals real juniors onto the slots.
// Each CSV line: student_id[,name][,max_juniors]. max_juniors (default 1) only
// matters for seniors: each junior = one hint set the senior writes.
// Juniors are dealt in rounds over shuffled seniors still under capacity, so load stays balanced.
import { randomInt } from 'node:crypto';
import { sql, migrate } from './db';

type Row = { id: string; name: string; cap: number };
// Placeholder junior id. Never matches the login ID pattern, so nobody can log in as a slot.
export const SLOT = 'R';
const shuffle = <T>(a: T[]) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };

export function parse(text: string): Row[] {
  return text.split(/\r?\n/).map(l => {
    const c = l.indexOf(',');
    if (c < 0) return { id: l.trim(), name: '', cap: 1 };
    const rest = l.slice(c + 1).trim(), m = rest.match(/^(?:(.*),)?\s*([0-9]+)$/);
    return { id: l.slice(0, c).trim(), name: m ? (m[1] ?? '').trim() : rest, cap: m ? Number(m[2]) : 1 };
  }).filter(r => /^[0-9]{8,11}$/.test(r.id));
}

export function pair(seniors: Row[], juniors: Row[]) {
  const s = shuffle(seniors), j = shuffle(juniors), slots: Row[] = [];
  for (let round = 0; slots.length < j.length; round++) {
    const open = s.filter(x => x.cap > round);
    if (!open.length) throw new Error(`${j.length} juniors but seniors can only take ${slots.length}`);
    slots.push(...open);
  }
  return j.map((jr, i) => ({ junior: jr, senior: slots[i]! }));
}

// Fewer juniors than slots: drop one slot at a time, never a senior's last slot while
// another choice exists, then empty slots before ones with hints, then from whoever has most.
type Slot = { id: string; senior: string; used: boolean };
export function assign(slots: Slot[], juniors: Row[]) {
  if (juniors.length > slots.length) throw new Error(`${juniors.length} juniors but only ${slots.length} reserved slots`);
  let keep = shuffle(slots);
  while (keep.length > juniors.length) {
    const n = (s: Slot) => keep.filter(k => k.senior === s.senior).length;
    // lower = dropped first; n < 100 so the tiers never overlap
    const cost = (s: Slot) => (n(s) === 1 ? 10_000 : 0) + (s.used ? 100 : 0) - n(s);
    const drop = keep.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    keep = keep.filter(k => k !== drop);
  }
  return shuffle(juniors).map((junior, i) => ({ slot: keep[i]!.id, junior }));
}

if (import.meta.main && process.argv.includes('--assign')) {
  const [jf] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  if (!jf) { console.error('usage: bun src/pair.ts --assign juniors.csv'); process.exit(1); }
  const juniors = parse(await Bun.file(jf).text());
  await migrate();
  const slots: Slot[] = await sql`SELECT junior_id AS id, senior_id AS senior, EXISTS (SELECT 1 FROM hints h WHERE h.junior_id = p.junior_id AND (h.text <> '' OR h.image IS NOT NULL)) AS used
    FROM pairs p WHERE junior_id LIKE ${SLOT + '%'}`;
  const taken = new Set((await sql`SELECT junior_id, senior_id FROM pairs`).flatMap((r: any) => [r.junior_id, r.senior_id]));
  const dup = juniors.find(j => taken.has(j.id));
  if (dup) { console.error(`${dup.id} is already in pairs`); process.exit(1); }
  let rows: ReturnType<typeof assign>;
  try { rows = assign(slots, juniors); } catch (e) { console.error((e as Error).message); process.exit(1); }
  await sql.begin(async tx => {
    // hints follow via ON UPDATE CASCADE
    for (const { slot, junior } of rows)
      await tx`UPDATE pairs SET junior_id = ${junior.id}, junior_name = ${junior.name} WHERE junior_id = ${slot}`;
    await tx`DELETE FROM pairs WHERE junior_id LIKE ${SLOT + '%'}`;
  });
  console.log(`assigned ${rows.length} juniors, dropped ${slots.length - rows.length} slots`);
  process.exit(0);
}

if (import.meta.main) {
  const [sf, jf] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  if (!sf || !jf) { console.error('usage: bun src/pair.ts seniors.csv (juniors.csv | <slot count>) [--force]'); process.exit(1); }
  const seniors = parse(await Bun.file(sf).text());
  const juniors = /^[0-9]+$/.test(jf)
    ? Array.from({ length: Number(jf) }, (_, i) => ({ id: SLOT + String(i + 1).padStart(3, '0'), name: '', cap: 1 }))
    : parse(await Bun.file(jf).text());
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
