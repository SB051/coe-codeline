'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Me = {
  id: string; name: string; now: number; hintReveal: number[]; seniorReveal: number;
  asSenior: { id: string; name: string; hints: (string | null)[] }[];
  asJunior: { hints: (string | null)[]; senior: { id: string; name: string } | null } | null;
};

const ROMAN = ['I', 'II', 'III'];
const fmtDate = (t: number) => new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(t) + ' น.';

function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d > 0 ? `${d} วัน ` : ''}${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api${path}`, { ...init, headers: { 'content-type': 'application/json' } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error ?? 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง'), { status: r.status });
  return body as T;
}

export default function Page() {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const offset = useRef(0); // server clock - client clock, so countdowns ignore a wrong phone clock

  const load = useCallback((m: Me | null) => {
    if (m) offset.current = m.now - Date.now();
    setMe(m);
    setReady(true);
  }, []);

  useEffect(() => { api<Me>('/me').then(load, () => load(null)); }, [load]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, []);

  // Refetch when a reveal moment passes so the new hint appears without reload.
  const passed = me ? [...me.hintReveal, me.seniorReveal].filter(t => now >= t).length : 0;
  const lastPassed = useRef(passed);
  useEffect(() => {
    if (me && passed !== lastPassed.current) api<Me>('/me').then(load, () => {});
    lastPassed.current = passed;
  }, [passed, me, load]);

  return (
    <div className="shell">
      <header className="top">
        <span className="eyebrow latin">Computer Engineering</span>
        <span className="eyebrow latin">Codeline · MMXXVI</span>
      </header>
      {!ready ? <div className="loading" aria-busy="true" /> : me ? <Dashboard me={me} now={now} onChange={load} /> : <Login onLogin={load} />}
      <footer className="foot"><span className="eyebrow latin">CoE Codeline</span></footer>
    </div>
  );
}

function Login({ onLogin }: { onLogin: (m: Me) => void }) {
  const [id, setId] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { onLogin(await api<Me>('/login', { method: 'POST', body: JSON.stringify({ id: id.trim() }) })); }
    catch (e) { setErr((e as { status?: number }).status === 422 ? 'รหัสนักศึกษาไม่ถูกต้อง' : (e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <main className="login">
      <p className="eyebrow">ฤดูกาลรับน้อง 2569</p>
      <h1 className="display">สายรหัส</h1>
      <p className="lede">ทุกคำใบ้ พาเข้าใกล้กันอีกนิด</p>
      <form onSubmit={submit} className="login-form">
        <label htmlFor="sid" className="eyebrow">รหัสนักศึกษา</label>
        <input id="sid" inputMode="numeric" autoComplete="username" placeholder="68XXXXXXXX" value={id}
          onChange={e => setId(e.target.value.replace(/\D/g, '').slice(0, 11))} required minLength={8} />
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn" disabled={busy || id.length < 8}>{busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}</button>
      </form>
    </main>
  );
}

function Dashboard({ me, now, onChange }: { me: Me; now: number; onChange: (m: Me | null) => void }) {
  async function logout() { await api('/logout', { method: 'POST' }).catch(() => {}); onChange(null); }
  return (
    <main className="dash">
      <section className="hello">
        <div>
          <p className="eyebrow">ยินดีต้อนรับ</p>
          <h1 className="title">{me.name || me.id}</h1>
          <p className="mono muted">{me.id}</p>
        </div>
        <button className="link" onClick={logout}>ออกจากระบบ</button>
      </section>

      {me.asJunior && <JuniorView me={me} now={now} />}
      {me.asSenior.length > 0 && <SeniorView me={me} now={now} onChange={onChange} />}
    </main>
  );
}

function JuniorView({ me, now }: { me: Me; now: number }) {
  const j = me.asJunior!;
  return (
    <section className="block">
      <h2 className="section-title"><span className="eyebrow">ส่วนที่ 01</span>คำใบ้จากพี่รหัส</h2>
      <ol className="hints">
        {me.hintReveal.map((t, i) => {
          const open = now >= t;
          return (
            <li key={i} className={`hint ${open ? 'open' : 'locked'}`}>
              <div className="hint-head">
                <span className="numeral">{ROMAN[i]}</span>
                <span className="eyebrow">{fmtDate(t)}</span>
              </div>
              {open
                ? j.hints[i] ? <p className="hint-text">{j.hints[i]}</p> : <p className="muted">พี่รหัสยังไม่ได้เขียนคำใบ้นี้</p>
                : <div>
                    <p className="eyebrow dim">เปิดเผยในอีก</p>
                    {t - now >= 86400000 && <p className="days">{Math.floor((t - now) / 86400000)} วัน</p>}
                    <p className="count mono">{countdown((t - now) % 86400000)}</p>
                  </div>}
            </li>
          );
        })}
      </ol>

      <div className={`reveal ${j.senior ? 'open' : ''}`}>
        <p className="eyebrow">พี่รหัสของคุณคือ</p>
        {j.senior
          ? <><p className="display-sm">{j.senior.name || j.senior.id}</p><p className="mono muted">{j.senior.id}</p></>
          : <><p className="display-sm veiled">· · ·</p><p className="mono muted">เฉลย {fmtDate(me.seniorReveal)} — อีก {countdown(me.seniorReveal - now)}</p></>}
      </div>
    </section>
  );
}

function SeniorView({ me, now, onChange }: { me: Me; now: number; onChange: (m: Me) => void }) {
  return (
    <section className="block">
      <h2 className="section-title"><span className="eyebrow">ส่วนที่ {me.asJunior ? '02' : '01'}</span>คำใบ้ถึงน้องรหัส</h2>
      <p className="muted note">คำใบ้แต่ละข้อแก้ไขได้จนถึงเวลาเปิดเผย หลังจากนั้นจะล็อกถาวร</p>
      {me.asSenior.map(j => <HintEditor key={j.id} junior={j} me={me} now={now} onChange={onChange} />)}
    </section>
  );
}

function HintEditor({ junior, me, now, onChange }: { junior: Me['asSenior'][number]; me: Me; now: number; onChange: (m: Me) => void }) {
  const [draft, setDraft] = useState(() => junior.hints.map(h => h ?? ''));
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' | 'error'; msg?: string }>({ kind: 'idle' });
  const dirty = draft.some((d, i) => d.trim() !== (junior.hints[i] ?? ''));

  async function save() {
    setState({ kind: 'saving' });
    try {
      const m = await api<Me>(`/hints/${junior.id}`, { method: 'PUT', body: JSON.stringify({ hints: draft }) });
      onChange(m);
      setDraft(m.asSenior.find(x => x.id === junior.id)!.hints.map(h => h ?? ''));
      setState({ kind: 'saved' });
    } catch (e) { setState({ kind: 'error', msg: (e as Error).message }); }
  }

  return (
    <article className="editor">
      <header className="editor-head">
        <div>
          <p className="eyebrow">น้องรหัส</p>
          <h3 className="title-sm">{junior.name || junior.id}</h3>
        </div>
        <span className="mono muted">{junior.id}</span>
      </header>
      {me.hintReveal.map((t, i) => {
        const locked = now >= t;
        return (
          <div key={i} className={`field ${locked ? 'locked' : ''}`}>
            <label htmlFor={`h-${junior.id}-${i}`} className="field-label">
              <span><span className="numeral-sm">{ROMAN[i]}</span>คำใบ้ที่ {i + 1}</span>
              <span className="eyebrow">{locked ? 'เปิดเผยแล้ว' : `เปิด ${fmtDate(t)}`}</span>
            </label>
            <textarea id={`h-${junior.id}-${i}`} rows={2} maxLength={500} readOnly={locked} value={draft[i]}
              placeholder={locked ? '— ไม่มีคำใบ้ —' : 'เขียนคำใบ้…'}
              onChange={e => { const d = [...draft]; d[i] = e.target.value; setDraft(d); setState({ kind: 'idle' }); }} />
          </div>
        );
      })}
      <div className="editor-foot">
        <span className={`status ${state.kind}`} role="status">
          {state.kind === 'saved' ? 'บันทึกแล้ว' : state.kind === 'error' ? state.msg : dirty ? 'ยังไม่ได้บันทึก' : ''}
        </span>
        <button className="btn" onClick={save} disabled={!dirty || state.kind === 'saving'}>
          {state.kind === 'saving' ? 'กำลังบันทึก…' : 'บันทึก'}
        </button>
      </div>
    </article>
  );
}
