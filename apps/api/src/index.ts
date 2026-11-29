import { Elysia, t } from 'elysia';
import { s3 } from 'bun';
import { sql, migrate } from './db';
import { imageType } from './image';

const SECRET = process.env.SESSION_SECRET;
if (!SECRET || SECRET.length < 32) throw new Error('SESSION_SECRET must be set (>= 32 chars)');
// Shared password for seniors (IDs starting with 68); juniors log in with ID only.
const SENIOR_PASSWORD = process.env.SENIOR_PASSWORD;
if (!SENIOR_PASSWORD) throw new Error('SENIOR_PASSWORD must be set');

// Fixed Bangkok times, independent of the server's TZ.
export const HINT_REVEAL = ['2026-11-20T09:00:00+07:00', '2026-11-28T09:00:00+07:00', '2026-12-05T09:00:00+07:00'].map(Date.parse);
// Senior identity is revealed after the 5 Dec event; exact time is set in .env.
export const SENIOR_REVEAL = Date.parse(process.env.SENIOR_REVEAL_AT ?? '2026-12-05T18:00:00+07:00');
if (Number.isNaN(SENIOR_REVEAL)) throw new Error('SENIOR_REVEAL_AT is not a valid date');

const ID = t.String({ pattern: '^[0-9]{8,11}$' });
// Hint routes also accept placeholder slots (R001…) from pair.ts; login stays ID-only.
const JUNIOR = t.String({ pattern: '^([0-9]{8,11}|R[0-9]{3})$' });
// Literal strings, not t.Numeric: numeric param coercion throws in Elysia 1.4.32 on Bun 1.3.
const HINT_PARAMS = t.Object({ junior: JUNIOR, idx: t.Union([t.Literal('0'), t.Literal('1'), t.Literal('2')]) });
const MAX_HINT = 500;
const MAX_IMAGE = 10 * 1024 * 1024;
// Bun's s3 client reads S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY (Cloudflare R2).
const IMAGES = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'].every(k => process.env[k]);

// shortcut: in-memory per-IP limiter, resets on restart; fine for one API instance.
const attempts = new Map<string, { n: number; reset: number }>();
function limited(ip: string) {
  const now = Date.now(), a = attempts.get(ip);
  if (!a || a.reset < now) { attempts.set(ip, { n: 1, reset: now + 60_000 }); return false; }
  return ++a.n > 10;
}

type Pair = { junior_id: string; junior_name: string; senior_id: string; senior_name: string };

type HintRow = { text: string; image: string | null; updated_at: Date };

async function hintsOf(junior: string) {
  const out: (HintRow | null)[] = [null, null, null];
  for (const r of await sql`SELECT idx, text, image, updated_at FROM hints WHERE junior_id = ${junior}`) out[r.idx] = r;
  return out;
}

// R2 keys stay server-side; clients load images via GET /hints/:junior/:idx/image.
const view = (h: HintRow | null) => h && (h.text || h.image) ? { text: h.text, image: !!h.image, v: +h.updated_at } : null;

// Only the junior's senior may edit, and only before that hint is revealed
// (frozen so juniors never see it change); a revealed hint that is still empty may be filled in.
// idx -1 = ownership check only.
async function editable(user: string, junior: string, idx: number, filled: boolean) {
  const [pair] = await sql`SELECT 1 FROM pairs WHERE junior_id = ${junior} AND senior_id = ${user}`;
  if (!pair) return { code: 403, error: 'ไม่ใช่น้องรหัสของคุณ' } as const;
  if (idx >= 0 && filled && Date.now() >= HINT_REVEAL[idx]!) return { code: 409, error: `คำใบ้ที่ ${idx + 1} เปิดเผยแล้ว แก้ไขไม่ได้` } as const;
  return null;
}

const dropImage = (key: string | null | undefined) => { if (key) s3.delete(key).catch(e => console.error('r2 delete', key, e)); };

async function me(id: string) {
  const now = Date.now();
  const juniors: Pair[] = await sql`SELECT * FROM pairs WHERE senior_id = ${id} ORDER BY junior_id`;
  const [mine]: Pair[] = await sql`SELECT * FROM pairs WHERE junior_id = ${id}`;
  const [self]: Pair[] = await sql`SELECT * FROM pairs WHERE junior_id = ${id} OR senior_id = ${id} LIMIT 1`;
  const name = self ? (self.junior_id === id ? self.junior_name : self.senior_name) : '';

  return {
    id, name, now, hintReveal: HINT_REVEAL, seniorReveal: SENIOR_REVEAL, images: IMAGES,
    asSenior: await Promise.all(juniors.map(async p => ({ id: p.junior_id, name: p.junior_name, hints: (await hintsOf(p.junior_id)).map(view) }))),
    // Unrevealed hint text and the senior's identity never leave the server early.
    asJunior: mine ? {
      hints: (await hintsOf(id)).map((h, i) => (now >= HINT_REVEAL[i]! ? view(h) : null)),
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
    const wrong = body.password !== SENIOR_PASSWORD;
    // Prefix check first so 68 IDs can't be probed without the password.
    if (body.id.startsWith('68') && wrong) return status(401, { error: 'รหัสผ่านไม่ถูกต้อง' });
    // bool_or: null = not in pairs; true = a senior, whatever the ID prefix.
    const [{ senior }] = await sql`SELECT bool_or(senior_id = ${body.id}) AS senior FROM pairs WHERE junior_id = ${body.id} OR senior_id = ${body.id}`;
    if (senior === null) return status(404, { error: 'ไม่พบรหัสนี้ในสายรหัส' });
    if (senior && wrong) return status(401, { error: 'รหัสผ่านไม่ถูกต้อง' });
    cookie.sid!.set({ value: body.id, httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 60 * 60 * 24 * 30 });
    return me(body.id);
  }, { body: t.Object({ id: ID, password: t.Optional(t.String({ maxLength: 200 })) }) })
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
      const current = await hintsOf(junior);
      const next = body.hints.map(h => h.trim().slice(0, MAX_HINT));
      // An image hint has text ''; sending '' leaves it alone, sending text replaces the image.
      const changed = [0, 1, 2].filter(i => next[i] !== (current[i]?.text ?? ''));
      for (const i of changed.length ? changed : [-1]) {
        const no = await editable(user, junior, i, !!view(current[i] ?? null));
        if (no) return status(no.code, { error: no.error });
      }
      await sql.begin(async tx => {
        for (const i of changed)
          await tx`INSERT INTO hints (junior_id, idx, text) VALUES (${junior}, ${i}, ${next[i]})
            ON CONFLICT (junior_id, idx) DO UPDATE SET text = excluded.text, image = NULL, updated_at = now()`;
      });
      for (const i of changed) dropImage(current[i]?.image);
      return me(user);
    }, { params: t.Object({ junior: JUNIOR }), body: t.Object({ hints: t.Array(t.String({ maxLength: 2000 }), { minItems: 3, maxItems: 3 }) }) })
    .post('/hints/:junior/:idx/image', async ({ user, params: { junior, idx: raw }, body: { file }, status }) => {
      const idx = Number(raw);
      if (!IMAGES) return status(503, { error: 'ยังไม่เปิดให้อัปโหลดรูป' });
      const [old] = await sql`SELECT image, text FROM hints WHERE junior_id = ${junior} AND idx = ${idx}`;
      const no = await editable(user, junior, idx, !!(old?.image || old?.text));
      if (no) return status(no.code, { error: no.error });
      if (file.size > MAX_IMAGE) return status(413, { error: 'รูปใหญ่เกิน 10 MB' });
      const bytes = new Uint8Array(await file.arrayBuffer()), type = imageType(bytes);
      if (!type) return status(415, { error: 'รองรับเฉพาะรูป JPG, PNG, WebP หรือ GIF' });
      // Random key: replacing never reuses a cached URL, and keys can't be guessed.
      const key = `hints/${junior}/${idx}-${crypto.randomUUID()}`;
      await s3.write(key, bytes, { type });
      await sql`INSERT INTO hints (junior_id, idx, text, image) VALUES (${junior}, ${idx}, '', ${key})
        ON CONFLICT (junior_id, idx) DO UPDATE SET text = '', image = excluded.image, updated_at = now()`;
      dropImage(old?.image);
      return me(user);
    }, { params: HINT_PARAMS, body: t.Object({ file: t.File() }) })
    .delete('/hints/:junior/:idx/image', async ({ user, params: { junior, idx: raw }, status }) => {
      const idx = Number(raw);
      const no = await editable(user, junior, idx, true);
      if (no) return status(no.code, { error: no.error });
      const [old] = await sql`DELETE FROM hints WHERE junior_id = ${junior} AND idx = ${idx} AND image IS NOT NULL RETURNING image`;
      dropImage(old?.image);
      return me(user);
    }, { params: HINT_PARAMS })
    .get('/hints/:junior/:idx/image', async ({ user, params: { junior, idx: raw }, status, redirect }) => {
      const idx = Number(raw);
      const [h] = await sql`SELECT h.image, p.senior_id FROM hints h JOIN pairs p USING (junior_id)
        WHERE h.junior_id = ${junior} AND h.idx = ${idx}`;
      // Same rule as /me: the senior always, the junior only once revealed.
      const allowed = h?.image && (h.senior_id === user || (junior === user && Date.now() >= HINT_REVEAL[idx]!));
      if (!allowed || !IMAGES) return status(404, { error: 'ไม่พบรูป' });
      return redirect(s3.presign(h.image, { expiresIn: 300 }), 302);
    }, { params: HINT_PARAMS }));

if (import.meta.main) {
  await migrate();
  app.listen(Number(process.env.PORT ?? 3001));
  console.log(`api :${app.server?.port}`);
}
