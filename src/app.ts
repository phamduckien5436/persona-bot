import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { z } from 'zod';
import { advise, applyLearned, explain, learn, MODELS, ping, ROLES, runTest } from './ai.ts';
import { connectorRouter, invite, revokeMember } from './connector.ts';
import { InputError, now, STATUSES, type Store } from './db.ts';
import type { Settings } from './settings.ts';

z.config(z.locales.vi());

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

const text = (max: number) => z.string().trim().min(1).max(max);
const who = { author: text(80), role: z.enum(ROLES as [string, ...string[]]) };
const fields = z.record(z.string(), z.string().max(4000));

const NewItem = z.object({ type: z.enum(['persona', 'use_case', 'note', 'knowledge']), parent_id: z.number().int().nullable(), title: text(500), data: fields, author: who.author });
const EditItem = z.object({ title: text(500).optional(), data: fields.optional(), status: z.enum(STATUSES).optional() });
const NewMember = z.object({ name: text(80), role: who.role });
/** Duyệt ghi chú: thêm mục mới (type) hoặc sửa mục đang có (item_id). */
const NoteDecision = z.union([
  z.object({ accept: z.literal(false) }),
  z.object({ accept: z.literal(true), item_id: z.number().int(), title: text(500), data: fields }),
  z.object({ accept: z.literal(true), type: NewItem.shape.type, parent_id: z.number().int().nullable(), title: text(500), data: fields }),
]);
const Chat = z.object({ conversation_id: z.number().int().nullable(), message: text(20000), ...who });
const Feedback = z.object({
  target: z.enum(['message', 'issue']), target_id: z.number().int(), issue_index: z.number().int().min(0).nullable(),
  verdict: z.enum(['dung', 'can_sua', 'sai']), reason: z.string().trim().max(4000), ...who,
}).refine((f) => f.verdict === 'dung' || f.reason, 'Hãy ghi lý do để AI học được');
const Run = z.object({
  persona_id: z.number().int(), use_case_ids: z.array(z.number().int()).min(1, 'Chọn ít nhất một use case').max(10),
  flow: text(300), goal: z.string().trim().max(1000), author: who.author,
  screens: z.array(z.object({ media_type: z.enum(['image/png', 'image/jpeg', 'image/webp']), data: z.base64() })).min(1, 'Thêm ít nhất một ảnh màn hình').max(12),
});
const SettingsPatch = z.object({ apiKey: z.string().trim().min(10).max(500).nullable().optional(), model: z.enum(MODELS).optional() });

type RunRow = { id: number; persona_id: number; use_case_ids: string; report: string | null } & Record<string, unknown>;
const runView = (r: RunRow) => ({ ...r, use_case_ids: JSON.parse(r.use_case_ids), report: r.report && JSON.parse(r.report) });

export interface Assistant { app: Express; learnNow: () => Promise<{ added: number; proposed: number; skipped: number; empty: boolean }> }

export function createApp(store: Store, settings: Settings, opts: { password?: string; localOnly: boolean; publicUrl?: string }): Assistant {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (_req, res) => void res.json({ ok: true }));
  if (opts.publicUrl) app.use(connectorRouter(store, opts.publicUrl));

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data:; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
    });
    // Chặn trang web lạ gọi vào ứng dụng đang chạy trên máy người dùng.
    const host = req.headers.host ?? '';
    if (opts.localOnly && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return void res.status(403).json({ error: 'Địa chỉ không hợp lệ' });
    const origin = req.headers.origin;
    if (origin && URL.parse(origin)?.host !== host) return void res.status(403).json({ error: 'Nguồn gọi không hợp lệ' });
    next();
  });

  if (opts.password) {
    const hash = (s: string) => createHash('sha256').update(s).digest();
    const want = hash(opts.password);
    app.use((req, res, next) => {
      const [, b64 = ''] = (req.headers.authorization ?? '').split(' ');
      const given = Buffer.from(b64, 'base64').toString('utf8').replace(/^[^:]*:/, '');
      if (timingSafeEqual(hash(given), want)) return next();
      res.set('WWW-Authenticate', 'Basic realm="Tro ly san pham", charset="UTF-8"').status(401).send('Cần mật khẩu');
    });
  }

  app.use(express.static('public'));
  app.use(express.json({ limit: '30mb' }));

  const pendingLog = () => store.one<{ n: number }>(`SELECT (SELECT COUNT(*) FROM messages WHERE learned = 0 AND role = 'user') + (SELECT COUNT(*) FROM feedback WHERE learned = 0) AS n`)!.n;

  app.get('/api/state', (_req, res) => {
    res.json({
      items: store.items(), evidence: store.evidence(), proposals: store.proposals(), roles: ROLES,
      questions: JSON.parse(store.getMeta('questions') ?? '[]'), pending: pendingLog(),
      lastLearn: store.getMeta('last_learn') ?? null, notes: store.notes(`n.state = 'pending'`), members: store.members(), connectorUrl: opts.publicUrl ? new URL('/mcp', opts.publicUrl).href : null,
      learnError: store.getMeta('learn_error') || null, settings: settings.view,
    });
  });

  app.post('/api/items', (req, res) => {
    const b = NewItem.parse(req.body);
    const id = store.tx(() => {
      const made = store.addItem(b.type, b.parent_id, b.title, b.data, 'xac_nhan');
      store.addEvidence(made, 'Nhân sự tự thêm vào kho', b.author);
      return made;
    });
    res.status(201).json(store.item(id));
  });
  app.patch('/api/items/:id', (req, res) => void res.json(store.updateItem(Number(req.params.id), EditItem.parse(req.body))));
  app.delete('/api/items/:id', (req, res) => { store.archive(Number(req.params.id)); res.json({ ok: true }); });

  app.post('/api/proposals/:id', (req, res) => {
    const { accept } = z.object({ accept: z.boolean() }).parse(req.body);
    const p = store.proposals().find((x) => x.id === Number(req.params.id));
    if (!p) throw new HttpError(404, 'Đề xuất này đã được xử lý');
    store.tx(() => {
      if (accept) { store.updateItem(p.item_id, { title: p.title, data: p.data, status: 'xac_nhan' }); store.addEvidence(p.item_id, p.quote, p.author); }
      store.run('UPDATE proposals SET state = ? WHERE id = ?', accept ? 'approved' : 'rejected', p.id);
    });
    res.json({ ok: true });
  });

  app.post('/api/notes/:id', (req, res) => {
    const b = NoteDecision.parse(req.body);
    const n = store.notes(`n.id = ? AND n.state = 'pending'`, Number(req.params.id))[0];
    if (!n) throw new HttpError(404, 'Ghi chú này đã được xử lý hoặc người gửi đã thu hồi');
    store.tx(() => {
      let itemId: number | null = null;
      if (b.accept) {
        itemId = 'item_id' in b ? store.updateItem(b.item_id, { title: b.title, data: b.data, status: 'xac_nhan' }).id : store.addItem(b.type, b.parent_id, b.title, b.data, 'xac_nhan');
        store.addEvidence(itemId, n.reason ? `${n.content} Lý do: ${n.reason}` : n.content, `${n.author} (${n.role}), ghi qua Claude`);
      }
      store.run('UPDATE notes SET state = ?, item_id = ? WHERE id = ?', b.accept ? 'approved' : 'rejected', itemId, n.id);
    });
    res.json({ ok: true });
  });

  app.post('/api/members', (req, res) => { const b = NewMember.parse(req.body); res.status(201).json(invite(store, b.name, b.role)); });
  app.delete('/api/members/:id', (req, res) => { revokeMember(store, Number(req.params.id)); res.json({ ok: true }); });

  app.get('/api/conversations', (_req, res) => void res.json(store.all('SELECT * FROM conversations ORDER BY id DESC LIMIT 100')));
  app.get('/api/conversations/:id', (req, res) => void res.json(store.all(
    `SELECT m.id, m.role, m.content, m.author, (SELECT verdict FROM feedback f WHERE f.target = 'message' AND f.target_id = m.id ORDER BY f.id DESC LIMIT 1) AS verdict
     FROM messages m WHERE conversation_id = ? ORDER BY m.id`, Number(req.params.id))));

  app.post('/api/chat', async (req, res) => {
    const b = Chat.parse(req.body);
    if (b.conversation_id !== null && !store.one('SELECT id FROM conversations WHERE id = ?', b.conversation_id)) throw new HttpError(404, 'Không tìm thấy cuộc trao đổi');
    const past = b.conversation_id === null ? [] : store.all<{ role: 'user' | 'assistant'; content: string }>('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id', b.conversation_id);
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }).flushHeaders();
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    try {
      const answer = await advise(settings.config, store, b.role, [...past.map(({ role, content }) => ({ role, content })), { role: 'user', content: b.message }], (t) => send({ text: t }), stop.signal);
      // Chỉ lưu khi có câu trả lời trọn vẹn, để lịch sử không bị lửng.
      const saved = store.tx(() => {
        const cid = b.conversation_id ?? store.run('INSERT INTO conversations (title, author, role, created_at) VALUES (?,?,?,?)', b.message.slice(0, 80), b.author, b.role, now());
        const put = (role: string, content: string, author: string) => store.run('INSERT INTO messages (conversation_id, role, content, author, created_at) VALUES (?,?,?,?,?)', cid, role, content, author, now());
        put('user', b.message, `${b.author} (${b.role})`);
        return { conversation_id: cid, message_id: put('assistant', answer, 'AI') };
      });
      send({ done: true, answer, ...saved });
    } catch (e) {
      if (!stop.signal.aborted) { console.error('chat:', e instanceof Error ? e.message : e); send({ error: explain(e) }); }
    }
    res.end();
  });

  app.post('/api/feedback', (req, res) => {
    const f = Feedback.parse(req.body);
    const found = f.target === 'message'
      ? store.one(`SELECT id FROM messages WHERE id = ? AND role = 'assistant'`, f.target_id)
      : (() => { const r = store.one<RunRow>('SELECT * FROM runs WHERE id = ?', f.target_id); return r?.report && JSON.parse(r.report).issues[f.issue_index ?? -1]; })();
    if (!found) throw new HttpError(404, 'Không tìm thấy nội dung cần góp ý');
    store.run('INSERT INTO feedback (target, target_id, issue_index, verdict, reason, author, role, created_at) VALUES (?,?,?,?,?,?,?,?)', f.target, f.target_id, f.issue_index, f.verdict, f.reason, f.author, f.role, now());
    res.status(201).json({ ok: true });
  });

  let learning: ReturnType<Assistant['learnNow']> | null = null;
  const doLearn: Assistant['learnNow'] = async () => {
    const msgs = store.all<{ id: number; conversation_id: number; role: string; content: string; author: string }>('SELECT * FROM messages WHERE learned = 0 ORDER BY id LIMIT 200');
    const fbs = store.all<{ id: number; target: string; target_id: number; issue_index: number | null; verdict: string; reason: string; author: string; role: string }>('SELECT * FROM feedback WHERE learned = 0 ORDER BY id LIMIT 200');
    if (!msgs.length && !fbs.length) return { added: 0, proposed: 0, skipped: 0, empty: true };
    const VERDICT: Record<string, string> = { dung: 'đúng', can_sua: 'cần sửa', sai: 'sai' };
    const about = (f: (typeof fbs)[number]) => {
      if (f.target === 'message') return `câu trả lời của AI: "${store.one<{ content: string }>('SELECT content FROM messages WHERE id = ?', f.target_id)?.content}"`;
      const r = store.one<RunRow>('SELECT * FROM runs WHERE id = ?', f.target_id)!;
      const issue = JSON.parse(r.report!).issues[f.issue_index!];
      return `lỗi AI tìm ra khi đóng vai persona #${r.persona_id}, use case ${JSON.parse(r.use_case_ids).map((i: number) => `#${i}`).join(', ')}: "${issue.title}"`;
    };
    const log = [
      ...msgs.map((m) => `[Hội thoại ${m.conversation_id}] ${m.author}: ${m.content}`),
      ...fbs.map((f) => `[Góp ý] ${f.author} (${f.role}) đánh giá "${VERDICT[f.verdict]}" cho ${about(f)}. Lý do: ${f.reason || 'không ghi'}`),
    ].join('\n\n');
    const out = await learn(settings.config, store.items(), log);
    return store.tx(() => {
      const r = applyLearned(store, out);
      for (const m of msgs) store.run('UPDATE messages SET learned = 1 WHERE id = ?', m.id);
      for (const f of fbs) store.run('UPDATE feedback SET learned = 1 WHERE id = ?', f.id);
      store.setMeta('questions', JSON.stringify(out.questions.slice(0, 3)));
      store.setMeta('last_learn', now());
      return { ...r, empty: false };
    });
  };
  const learnNow: Assistant['learnNow'] = () => {
    // Hai lần đúc rút cùng lúc sẽ ghi trùng, nên lần sau dùng chung kết quả của lần đang chạy.
    learning ??= doLearn()
      .then((r) => { store.setMeta('learn_error', ''); return r; }, (e) => { store.setMeta('learn_error', explain(e)); throw e; })
      .finally(() => { learning = null; });
    return learning;
  };
  app.post('/api/learn', async (_req, res) => {
    try { res.json(await learnNow()); } catch (e) { console.error('learn:', e instanceof Error ? e.message : e); throw new HttpError(502, explain(e)); }
  });

  app.get('/api/runs', (_req, res) => void res.json(store.all<RunRow>('SELECT * FROM runs ORDER BY id DESC LIMIT 50').map(runView)));
  app.get('/api/runs/:id', (req, res) => {
    const r = store.one<RunRow>('SELECT * FROM runs WHERE id = ?', Number(req.params.id));
    if (!r) throw new HttpError(404, 'Không tìm thấy lượt test');
    res.json(runView(r));
  });
  app.post('/api/runs', (req, res) => {
    const b = Run.parse(req.body);
    const items = store.items();
    if (items.find((i) => i.id === b.persona_id)?.type !== 'persona') throw new HttpError(400, 'Persona không còn trong kho');
    if (!b.use_case_ids.every((id) => items.some((i) => i.id === id && i.type === 'use_case' && i.parent_id === b.persona_id))) throw new HttpError(400, 'Use case không thuộc persona đã chọn');
    const id = store.run(`INSERT INTO runs (persona_id, use_case_ids, flow, goal, screens, state, author, created_at) VALUES (?,?,?,?,?,'running',?,?)`,
      b.persona_id, JSON.stringify(b.use_case_ids), b.flow, b.goal, b.screens.length, b.author, now());
    // Chạy nền vì có thể mất vài phút. Trình duyệt hỏi lại kết quả theo id.
    runTest(settings.config, items, b.persona_id, b.use_case_ids, b.flow, b.goal, b.screens).then(
      (report) => store.run(`UPDATE runs SET state = 'done', report = ? WHERE id = ?`, JSON.stringify(report), id),
      (e) => { console.error('run:', e instanceof Error ? e.message : e); store.run(`UPDATE runs SET state = 'failed', error = ? WHERE id = ?`, explain(e), id); },
    );
    res.status(202).json({ id });
  });

  app.put('/api/settings', (req, res) => { settings.update(SettingsPatch.parse(req.body)); res.json(settings.view); });
  app.post('/api/settings/test', async (_req, res) => {
    try { res.json({ model: await ping(settings.config) }); } catch (e) { throw new HttpError(502, explain(e)); }
  });

  app.use('/api', () => { throw new HttpError(404, 'Không có đường dẫn này'); });
  const onError: ErrorRequestHandler = (e, _req, res, _next) => {
    if (e instanceof z.ZodError) return void res.status(400).json({ error: e.issues[0]?.message ?? 'Dữ liệu chưa hợp lệ' });
    if (e instanceof InputError) return void res.status(400).json({ error: e.message });
    if (e instanceof HttpError) return void res.status(e.status).json({ error: e.message });
    if (e?.type === 'entity.too.large') return void res.status(413).json({ error: 'Ảnh quá nặng. Bớt ảnh rồi thử lại.' });
    if (e?.status === 400) return void res.status(400).json({ error: 'Dữ liệu gửi lên không đọc được' });
    console.error(e);
    res.status(500).json({ error: 'Máy chủ gặp lỗi' });
  };
  app.use(onError);
  return { app, learnNow };
}
