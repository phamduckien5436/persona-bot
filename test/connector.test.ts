import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { createApp } from '../src/app.ts';
import { Store } from '../src/db.ts';
import { Settings } from '../src/settings.ts';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const dir = mkdtempSync(join(tmpdir(), 'connector-'));
const store = new Store(join(dir, 'app.db'));
let web: Server, base: string;

before(async () => {
  web = createServer();
  base = await new Promise((r) => web.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(web.address() as AddressInfo).port}`)));
  web.on('request', createApp(store, new Settings(join(dir, 's.json')), { localOnly: true, publicUrl: base }).app);
});
after(() => web.close());

const call = async (path: string, method = 'GET', body?: unknown) => {
  const res = await fetch(`${base}/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json()) as any };
};

/** Đóng vai Claude: dùng client MCP chính thức, đi đủ các bước đăng nhập như claude.ai. */
class FakeClaude implements OAuthClientProvider {
  info: any; saved?: OAuthTokens; verifier = ''; url?: URL;
  redirectUrl = CALLBACK;
  clientMetadata = { client_name: 'Claude', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none' };
  state() { return 'trang-thai'; }
  clientInformation() { return this.info; }
  saveClientInformation(i: any) { this.info = i; }
  tokens() { return this.saved; }
  saveTokens(t: OAuthTokens) { this.saved = t; }
  redirectToAuthorization(u: URL) { this.url = u; }
  saveCodeVerifier(v: string) { this.verifier = v; }
  codeVerifier() { return this.verifier; }
}
const submit = (id: string, code: string) => fetch(`${base}/connect`, { method: 'POST', redirect: 'manual', headers: { Origin: base }, body: new URLSearchParams({ id, code }) });
async function connect(code: string) {
  const me = new FakeClaude();
  const first = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { authProvider: me });
  await assert.rejects(new Client({ name: 'claude', version: '1' }).connect(first), UnauthorizedError);
  const html = await (await fetch(me.url!)).text();
  const id = /name="id" value="([^"]+)"/.exec(html)![1]!;
  assert.match(await (await submit(id, 'ma-sai')).text(), /Mã mời không đúng/);
  const res = await submit(id, ` ${code} `);
  const back = new URL(res.headers.get('location')!);
  assert.equal(back.origin + back.pathname, CALLBACK);
  assert.equal(back.searchParams.get('state'), 'trang-thai');
  await first.finishAuth(back.searchParams.get('code')!);
  return { me, auth: back.searchParams.get('code')!, ...(await open(me)) };
}
async function open(me: FakeClaude) {
  const client = new Client({ name: 'claude', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { authProvider: me }));
  const use = async (name: string, args: object = {}) => { const r: any = await client.callTool({ name, arguments: args as any }); return { text: r.content[0].text as string, error: Boolean(r.isError) }; };
  return { client, use };
}
const token = (me: FakeClaude, body: Record<string, string>) => fetch(`${base}/token`, { method: 'POST', body: new URLSearchParams({ client_id: me.info.client_id, ...body }) });

let lan: Awaited<ReturnType<typeof connect>>, lanId: number;
test('đăng nhập bằng mã mời rồi thấy đủ công cụ', async () => {
  const made = await call('members', 'POST', { name: 'Lan', role: 'UI/UX' });
  lanId = made.body.id;
  lan = await connect(made.body.code);
  assert.deepEqual((await lan.client.listTools()).tools.map((t) => t.name), ['tim_kien_thuc', 'gui_ghi_chu', 'xem_ghi_chu_cua_toi', 'thu_hoi_ghi_chu']);
  const state = JSON.stringify((await call('state')).body);
  assert.ok(!state.includes(made.body.code) && !state.includes('code_hash'));
});

test('trọn vòng: gửi ghi chú, chờ duyệt, duyệt xong thì Claude lấy lại được', async () => {
  const useCase = store.items().find((i) => i.title === 'Ngừng bán hoặc xóa món')!;
  const note = { loai: 'luu_y', noi_dung: 'Bấm xóa phải có bước hoàn tác trong vài giây', ly_do: 'Hay bấm nhầm lúc đông khách', use_case: useCase.title };
  assert.match((await lan.use('gui_ghi_chu', { ghi_chu: [note] })).text, /Đã nhận 1 ghi chú/);
  assert.match((await lan.use('gui_ghi_chu', { ghi_chu: [note] })).text, /Đã nhận 0 .*Bỏ qua 1/);
  assert.doesNotMatch((await lan.use('tim_kien_thuc', { tu_khoa: 'hoàn tác' })).text, /trong vài giây/);

  const [n] = (await call('state')).body.notes;
  assert.equal(n.author, 'Lan');
  assert.equal((await call(`notes/${n.id}`, 'POST', { accept: true, type: 'note', parent_id: null, title: n.content, data: {} })).status, 400);
  assert.equal((await call(`notes/${n.id}`, 'POST', { accept: true, type: 'note', parent_id: useCase.id, title: n.content, data: { severity: 'cao' } })).status, 200);
  assert.equal((await call(`notes/${n.id}`, 'POST', { accept: false })).status, 404);

  assert.match((await lan.use('tim_kien_thuc', { tu_khoa: 'hoan tac' })).text, /trong vài giây \(đội đã xác nhận\) \| thuộc: .*\(giả định\) › Ngừng bán/);
  assert.match((await lan.use('xem_ghi_chu_cua_toi')).text, /đã vào kho/);
  assert.match(store.evidence().at(-1)!.quote, /Lý do: Hay bấm nhầm/);
});

test('ghi chú liên quan mục đang có thì sửa mục đó, không tạo mục mới', async () => {
  const it = store.items().find((i) => i.title === 'Tạo combo')!, count = store.items().length;
  await lan.use('gui_ghi_chu', { ghi_chu: [{ loai: 'gop_y', noi_dung: 'Tạo combo diễn ra hằng tuần chứ không phải thỉnh thoảng', muc_lien_quan: it.id }, { loai: 'gop_y', noi_dung: 'Mã liên quan này không tồn tại', muc_lien_quan: 99999 }] });
  const [a, b] = (await call('state')).body.notes;
  assert.deepEqual([a.related_id, b.related_id], [it.id, null]);
  await call(`notes/${a.id}`, 'POST', { accept: true, item_id: it.id, title: it.title, data: { frequency: 'Hằng tuần' } });
  await call(`notes/${b.id}`, 'POST', { accept: false });
  assert.equal(store.item(it.id)!.data.frequency, 'Hằng tuần');
  assert.equal(store.items().length, count);
});

test('không trả mục giả định cho Claude', async () => {
  const guess = store.items().find((i) => i.type === 'note' && i.status === 'gia_dinh')!;
  assert.ok(!(await lan.use('tim_kien_thuc', { tu_khoa: guess.title.slice(0, 190) })).text.includes(`[#${guess.id}]`));
});

test('mỗi người chỉ thấy và thu hồi được ghi chú của mình, thu hồi là xóa nội dung', async () => {
  const minh = await connect((await call('members', 'POST', { name: 'Minh', role: 'BA' })).body.code);
  await lan.use('gui_ghi_chu', { ghi_chu: [{ loai: 'gop_y', noi_dung: 'Ghi chú lỡ gửi nhầm' }] });
  const id = (await call('state')).body.notes[0].id;
  assert.match((await minh.use('xem_ghi_chu_cua_toi')).text, /Chưa gửi/);
  assert.equal((await minh.use('thu_hoi_ghi_chu', { ma: id })).error, true);
  assert.equal((await lan.use('thu_hoi_ghi_chu', { ma: id })).error, false);
  assert.equal(store.one<{ content: string }>('SELECT content FROM notes WHERE id = ?', id)!.content, '');
  assert.equal((await call('state')).body.notes.length, 0);
});

test('chặn ghi chú quá dài, để không gửi nguyên đoạn chat', async () => {
  assert.equal((await lan.use('gui_ghi_chu', { ghi_chu: [{ loai: 'gop_y', noi_dung: 'a'.repeat(501) }] })).error, true);
});

test('token: mã dùng một lần, làm mới được, sai máy chủ thì từ chối', async () => {
  const reuse = await token(lan.me, { grant_type: 'authorization_code', code: lan.auth, code_verifier: lan.me.verifier, redirect_uri: CALLBACK });
  assert.equal(((await reuse.json()) as any).error, 'invalid_grant');
  const refresh = { grant_type: 'refresh_token', refresh_token: lan.me.saved!.refresh_token! };
  assert.equal((await token(lan.me, { ...refresh, resource: 'https://khac.example/mcp' })).status, 400);
  const old = lan.me.saved!.access_token;
  lan.me.saved = (await (await token(lan.me, { ...refresh, resource: `${base}/mcp` })).json()) as OAuthTokens;
  assert.notEqual(lan.me.saved.access_token, old);
  assert.match((await (await open(lan.me)).use('xem_ghi_chu_cua_toi')).text, /Mã/);
  assert.ok(!store.all<{ hash: string }>('SELECT hash FROM oauth_grants').some((g) => g.hash === lan.me.saved!.access_token));
});

test('thu hồi quyền thì mất kết nối ngay', async () => {
  await call(`members/${lanId}`, 'DELETE');
  const res = await fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${lan.me.saved!.access_token}`, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate')!, /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.equal((await token(lan.me, { grant_type: 'refresh_token', refresh_token: lan.me.saved!.refresh_token! })).status, 400);
});

test('chỉ Claude đăng ký được', async () => {
  const reg = (uri: string) => fetch(`${base}/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: [uri] }) }).then((r) => r.status);
  assert.deepEqual([await reg(CALLBACK), await reg('http://localhost:3118/callback'), await reg('https://la.example/cb')], [201, 201, 400]);
});

test('qua địa chỉ công khai chỉ vào được connector, không vào được giao diện quản trị', async () => {
  const via = (path: string) => new Promise<number>((ok) => request(`${base}${path}`, { headers: { Host: 'kho.example.com' } }, (r) => { r.resume(); ok(r.statusCode!); }).end());
  assert.deepEqual([await via('/'), await via('/api/state'), await via('/.well-known/oauth-protected-resource/mcp'), await via('/healthz')], [403, 403, 200, 200]);
});
