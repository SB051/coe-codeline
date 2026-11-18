// Random pairing. Usage: bun src/pair.ts seniors.csv juniors.csv [--force]
// Each CSV line: student_id[,name]. Juniors are spread round-robin over shuffled
// seniors, so every senior gets floor/ceil(juniors/seniors) juniors.
import { randomInt } from 'node:crypto';
import { sql, migrate } from './db';

type Row = { id: string; name: string };

export function parse(text: string): Row[] {
  return text.split(/\r?\n/).map(l => {
    const c = l.indexOf(',');
    return c < 0 ? { id: l.trim(), name: '' } : { id: l.slice(0, c).trim(), name: l.slice(c + 1).trim() };
  }).filter(r => /^[0-9]{8,11}$/.test(r.id));
}

export function pair(seniors: Row[], juniors: Row[]) {
  const shuffle = <T>(a: T[]) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };
  const s = shuffle(seniors), j = shuffle(juniors);
  return j.map((jr, i) => ({ junior: jr, senior: s[i % s.length]! }));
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
  const rows = pair(seniors, juniors);
  await sql.begin(async tx => {
    await tx`DELETE FROM pairs`;
    for (const { junior, senior } of rows)
      await tx`INSERT INTO pairs VALUES (${junior.id}, ${junior.name}, ${senior.id}, ${senior.name})`;
  });
  console.log(`paired ${rows.length} juniors with ${seniors.length} seniors`);
  process.exit(0);
}
