import { Elysia, t } from 'elysia';
import { sql, migrate } from './db';

const SECRET = process.env.SESSION_SECRET;
if (!SECRET || SECRET.length < 32) throw new Error('SESSION_SECRET must be set (>= 32 chars)');

// Fixed Bangkok times, independent of the server's TZ.
export const HINT_REVEAL = ['2026-11-20T09:00:00+07:00', '2026-11-28T09:00:00+07:00', '2026-12-05T09:00:00+07:00'].map(Date.parse);
// Senior identity is revealed after the 5 Dec event; exact time is set in .env.
export const SENIOR_REVEAL = Date.parse(process.env.SENIOR_REVEAL_AT ?? '2026-12-05T18:00:00+07:00');
if (Number.isNaN(SENIOR_REVEAL)) throw new Error('SENIOR_REVEAL_AT is not a valid date');

const ID = t.String({ pattern: '^[0-9]{8,11}$' });
const MAX_HINT = 500;

// shortcut: in-memory per-IP limiter, resets on restart; fine for one API instance.
const attempts = new Map<string, { n: number; reset: number }>();
function limited(ip: string) {
  const now = Date.now(), a = attempts.get(ip);
  if (!a || a.reset < now) { attempts.set(ip, { n: 1, reset: now + 60_000 }); return false; }
  return ++a.n > 10;
}

type Pair = { junior_id: string; junior_name: string; senior_id: string; senior_name: string };

async function hintsOf(junior: string) {
  const out: (string | null)[] = [null, null, null];
  for (const r of await sql`SELECT idx, text FROM hints WHERE junior_id = ${junior}`) out[r.idx] = r.text;
  return out;
}

async function me(id: string) {
  const now = Date.now();
  const juniors: Pair[] = await sql`SELECT * FROM pairs WHERE senior_id = ${id} ORDER BY junior_id`;
  const [mine]: Pair[] = await sql`SELECT * FROM pairs WHERE junior_id = ${id}`;
  const [self]: Pair[] = await sql`SELECT * FROM pairs WHERE junior_id = ${id} OR senior_id = ${id} LIMIT 1`;
  const name = self ? (self.junior_id === id ? self.junior_name : self.senior_name) : '';

  return {
    id, name, now, hintReveal: HINT_REVEAL, seniorReveal: SENIOR_REVEAL,
    asSenior: await Promise.all(juniors.map(async p => ({ id: p.junior_id, name: p.junior_name, hints: await hintsOf(p.junior_id) }))),
    // Unrevealed hint text and the senior's identity never leave the server early.
    asJunior: mine ? {
      hints: (await hintsOf(id)).map((text, i) => (now >= HINT_REVEAL[i]! ? text : null)),
      senior: now >= SENIOR_REVEAL ? { id: mine.senior_id, name: mine.senior_name } : null,
    } : null,
  };
}

const secure = process.env.NODE_ENV === 'production';

export const app = new Elysia({ cookie: { secrets: SECRET, sign: ['sid'] } })
  .get('/health', () => 'ok')
  .post('/login', async ({ body, cookie, request, server, status }) => {
    const ip = request.headers.get('cf-connecting-ip') ?? server?.requestIP(request)?.address ?? '?';
    if (limited(ip)) return status(429, { error: 'ลองบ่อยเกินไป รอสักครู่แล้วลองใหม่' });
    const [hit] = await sql`SELECT 1 FROM pairs WHERE junior_id = ${body.id} OR senior_id = ${body.id} LIMIT 1`;
    if (!hit) return status(404, { error: 'ไม่พบรหัสนี้ในสายรหัส' });
    cookie.sid!.set({ value: body.id, httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 60 * 60 * 24 * 30 });
    return me(body.id);
  }, { body: t.Object({ id: ID }) })
  .post('/logout', ({ cookie }) => { cookie.sid?.remove(); return {}; })
  .guard({ cookie: t.Cookie({ sid: t.Optional(t.String()) }) }, app => app
    .resolve(({ cookie: { sid }, status }) => {
      // Signed cookie: Elysia rejects tampered values before this point.
      const user = sid?.value as string | undefined;
      if (!user) return status(401, { error: 'กรุณาเข้าสู่ระบบ' });
      return { user };
    })
    .get('/me', ({ user }) => me(user))
    .put('/hints/:junior', async ({ user, params: { junior }, body, status }) => {
      const [pair] = await sql`SELECT 1 FROM pairs WHERE junior_id = ${junior} AND senior_id = ${user}`;
      if (!pair) return status(403, { error: 'ไม่ใช่น้องรหัสของคุณ' });
      const now = Date.now(), current = await hintsOf(junior);
      const next = body.hints.map(h => h.trim().slice(0, MAX_HINT));
      for (let i = 0; i < 3; i++) {
        if (next[i] === (current[i] ?? '')) continue;
        // Revealed hints are frozen so juniors never see them change.
        if (now >= HINT_REVEAL[i]!) return status(409, { error: `คำใบ้ที่ ${i + 1} เปิดเผยแล้ว แก้ไขไม่ได้` });
      }
      await sql.begin(async tx => {
        for (let i = 0; i < 3; i++) {
          if (next[i] === (current[i] ?? '')) continue;
          await tx`INSERT INTO hints (junior_id, idx, text) VALUES (${junior}, ${i}, ${next[i]})
            ON CONFLICT (junior_id, idx) DO UPDATE SET text = excluded.text, updated_at = now()`;
        }
      });
      return me(user);
    }, { params: t.Object({ junior: ID }), body: t.Object({ hints: t.Array(t.String({ maxLength: 2000 }), { minItems: 3, maxItems: 3 }) }) }));

if (import.meta.main) {
  await migrate();
  app.listen(Number(process.env.PORT ?? 3001));
  console.log(`api :${app.server?.port}`);
}
