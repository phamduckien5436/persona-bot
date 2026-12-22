import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { Store, type Item } from '../src/db.ts';
import { Settings } from '../src/settings.ts';

// Máy chủ AI giả: trả đúng định dạng SSE của API, để test không tốn phí và không cần key.
let reply: { text: string; stop?: string; status?: number } = { text: '' };
let lastBody: any;
const ai = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c)).on('end', () => {
    lastBody = raw && JSON.parse(raw);
    if (reply.status) return void res.writeHead(reply.status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'x', message: 'lỗi giả' } }));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const ev = (type: string, o: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply.text } });
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: reply.stop ?? 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
    ev('message_stop', {});
    res.end();
  });
});

const dir = mkdtempSync(join(tmpdir(), 'tro-ly-'));
const store = new Store(join(dir, 'app.db'));
let web: Server, base: string;
const me = { author: 'Lan', role: 'UI/UX' };
const listen = (s: Server) => new Promise<string>((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
const call = async (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
  const res = await fetch(`${base}/api/${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json()) as any };
};
const chat = async (message: string, conversation_id: number | null = null) => {
  const res = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, conversation_id, ...me }) });
  return (await res.text()).trim().split('\n\n').map((l) => JSON.parse(l.slice(6)));
};
const find = (title: string) => store.items().find((i) => i.title === title) as Item;

before(async () => {
  process.env.ANTHROPIC_BASE_URL = await listen(ai);
  process.env.ANTHROPIC_API_KEY = 'sk-ant-gia-de-test';
  const { app } = createApp(store, new Settings(join(dir, 'settings.json')), { localOnly: true });
  web = createServer(app);
  base = await listen(web);
});
after(() => { web.close(); ai.close(); });

test('kho khởi tạo: persona là giả định, điều lấy từ tài liệu có nguồn', () => {
  const items = store.items();
  assert.ok(items.filter((i) => i.type === 'persona').every((i) => i.status === 'gia_dinh'));
  const urls = new Map(store.evidence().map((e) => [e.item_id, e.url]));
  assert.ok(items.filter((i) => i.status === 'tai_lieu').every((i) => urls.get(i.id)?.startsWith('https://')));
});

test('mở lại kho không nạp dữ liệu mẫu lần hai', () => {
  const n = store.items().length;
  assert.equal(new Store(join(dir, 'app.db')).items().length, n);
});

test('tư vấn: gửi kho cho AI, lưu hội thoại, lượt sau có lịch sử', async () => {
  reply = { text: 'Nên dẫn sang Ngừng bán [#1]' };
  const end = (await chat('Xóa món thế nào?')).at(-1);
  assert.equal(end.answer, reply.text);
  assert.match(JSON.stringify(lastBody.system), /Ngừng bán hoặc xóa món/);
  await chat('Còn combo?', end.conversation_id);
  assert.deepEqual(lastBody.messages.map((m: any) => m.role), ['user', 'assistant', 'user']);
});

test('tư vấn lỗi thì báo rõ và không lưu tin nhắn lửng', async () => {
  const n = store.all('SELECT id FROM messages').length;
  reply = { text: '', status: 401 };
  assert.match((await chat('x')).at(-1).error, /API key không đúng/);
  reply = { text: 'dở', stop: 'refusal' };
  assert.match((await chat('x')).at(-1).error, /từ chối/);
  assert.equal(store.all('SELECT id FROM messages').length, n);
});

test('góp ý "sai" phải có lý do', async () => {
  const id = store.one<{ id: number }>(`SELECT id FROM messages WHERE role = 'assistant'`)!.id;
  const f = { target: 'message', target_id: id, issue_index: null, verdict: 'sai', ...me };
  assert.equal((await call('feedback', 'POST', { ...f, reason: '' })).body.error, 'Hãy ghi lý do để AI học được');
  assert.equal((await call('feedback', 'POST', { ...f, reason: 'Thu ngân cũng cần xóa món' })).status, 201);
});

test('đúc rút: điều mới vào kho là giả định, điều sửa phải chờ duyệt, không học lại lần hai', async () => {
  const uc = find('Ngừng bán hoặc xóa món');
  reply = { text: JSON.stringify({
    additions: [
      { key: 'a1', type: 'persona', parent: '', title: 'Thu ngân', fields: [{ name: 'context', value: 'Ngồi quầy' }, { name: 'la', value: 'bỏ qua' }], quote: 'Thu ngân cũng cần xóa món', author: 'Lan' },
      { key: 'a2', type: 'use_case', parent: 'a1', title: 'Xóa món ở quầy', fields: [], quote: 'q', author: 'Lan' },
      { key: 'a3', type: 'note', parent: '#99999', title: 'Mục cha không có', fields: [], quote: 'q', author: 'Lan' },
    ],
    changes: [{ item_id: uc.id, title: uc.title, fields: [{ name: 'frequency', value: 'Hằng ngày' }], reason: 'Mâu thuẫn', quote: 'q', author: 'Lan' }],
    questions: ['Ai được xóa món?'],
  }) };
  const r = await call('learn', 'POST', {});
  assert.deepEqual(r.body, { added: 2, proposed: 1, skipped: 1, empty: false });
  assert.match(lastBody.messages[0].content[0].text, /Thu ngân cũng cần xóa món/);
  assert.equal(find('Thu ngân').status, 'gia_dinh');
  assert.deepEqual(find('Thu ngân').data, { context: 'Ngồi quầy' });
  assert.equal(find('Xóa món ở quầy').parent_id, find('Thu ngân').id);
  assert.notEqual(store.item(uc.id)!.data.frequency, 'Hằng ngày');

  const p = store.proposals()[0]!;
  await call(`proposals/${p.id}`, 'POST', { accept: true });
  assert.equal(store.item(uc.id)!.data.frequency, 'Hằng ngày');
  assert.equal(store.item(uc.id)!.status, 'xac_nhan');
  assert.equal((await call(`proposals/${p.id}`, 'POST', { accept: true })).status, 404);
  assert.equal((await call('learn', 'POST', {})).body.empty, true);
});

test('đúc rút lỗi thì giữ nguyên góp ý để học lại', async () => {
  const id = store.one<{ id: number }>(`SELECT id FROM messages WHERE role = 'assistant'`)!.id;
  await call('feedback', 'POST', { target: 'message', target_id: id, issue_index: null, verdict: 'dung', reason: '', ...me });
  reply = { text: '{"additions": [' };
  assert.equal((await call('learn', 'POST', {})).status, 502);
  const s = (await call('state')).body;
  assert.equal(s.pending, 1);
  assert.match(s.learnError, /sai định dạng/);
});

test('test luồng: chỉ gửi persona và use case đã chọn, trả báo cáo', async () => {
  const p = find('Quản lý nhà hàng'), uc = find('Tạo combo');
  const run = { persona_id: p.id, use_case_ids: [uc.id], flow: 'Tạo combo', goal: '', author: 'Lan', screens: [{ media_type: 'image/jpeg', data: 'AAAA' }] };
  assert.equal((await call('runs', 'POST', { ...run, use_case_ids: [find('Kiểm tra giá vốn của combo').id] })).status, 400);
  assert.equal((await call('runs', 'POST', { ...run, screens: [] })).body.error, 'Thêm ít nhất một ảnh màn hình');
  const report = { completed: 'hoàn thành', summary: 's', steps: [], issues: [{ title: 'Khó thấy nút', screen: 1, severity: 'cao', note_id: 0, reproduce: 'r', suggestion: 'g', confidence: 'thấp' }], missing: [] };
  reply = { text: JSON.stringify(report) };
  const { id } = (await call('runs', 'POST', run)).body;
  let r: any;
  do { await new Promise((ok) => setTimeout(ok, 20)); r = (await call(`runs/${id}`)).body; } while (r.state === 'running');
  assert.deepEqual(r.report, report);
  const brief = lastBody.messages[0].content[0].text;
  assert.match(brief, /Tạo combo/);
  assert.doesNotMatch(brief, /Người thiết lập ban đầu|Cập nhật giá nhiều món/);
  assert.equal((await call('feedback', 'POST', { target: 'issue', target_id: id, issue_index: 0, verdict: 'dung', reason: '', ...me })).status, 201);
  assert.equal((await call('feedback', 'POST', { target: 'issue', target_id: id, issue_index: 5, verdict: 'dung', reason: '', ...me })).status, 404);
});

test('bỏ persona thì bỏ cả mục con', async () => {
  const p = find('Thu ngân');
  await call(`items/${p.id}`, 'DELETE');
  assert.equal(find('Xóa món ở quầy'), undefined);
});

test('API key không bao giờ trả về trình duyệt, file chỉ chủ máy đọc được', async () => {
  const r = await call('settings', 'PUT', { apiKey: 'sk-ant-bi-mat-1234' });
  assert.equal(r.body.hint, '…1234');
  assert.doesNotMatch(JSON.stringify((await call('state')).body), /bi-mat/);
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'settings.json')).mode & 0o777, 0o600);
});

test('chặn trang web lạ và đòi mật khẩu khi có đặt', async () => {
  assert.equal((await call('state', 'GET', undefined, { Origin: 'https://la.example' })).status, 403);
  const { app } = createApp(store, new Settings(join(dir, 's2.json')), { localOnly: false, password: 'mật khẩu' });
  const s = createServer(app), url = await listen(s);
  const go = (pw?: string) => fetch(`${url}/api/state`, { headers: pw ? { Authorization: `Basic ${Buffer.from(`a:${pw}`).toString('base64')}` } : {} }).then((r) => r.status);
  assert.deepEqual([await go(), await go('sai'), await go('mật khẩu')], [401, 401, 200]);
  s.close();
});
