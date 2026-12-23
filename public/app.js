const $ = (id) => document.getElementById(id);
const page = $('page');

/** Tạo phần tử DOM. Chữ luôn đi qua text node nên nội dung từ AI hay người dùng không thành mã HTML. */
function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name);
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}

async function api(path, method = 'GET', body) {
  let res;
  try { res = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }); }
  catch { throw new Error('Không kết nối được tới ứng dụng. Kiểm tra máy chủ còn chạy không.'); }
  const out = await res.json().catch(() => ({ error: 'Máy chủ trả về dữ liệu lạ' }));
  if (!res.ok) throw new Error(out.error);
  return out;
}

let toastTimer;
function toast(text) { $('toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 5000); }
/** Chạy một thao tác, khóa nút trong lúc chờ và báo lỗi nếu có. */
const act = (fn) => async (ev) => {
  ev?.preventDefault?.();
  const btn = ev?.submitter ?? ev?.currentTarget;
  if (btn instanceof HTMLButtonElement) btn.disabled = true;
  try { await fn(ev); } catch (e) { toast(e.message); } finally { if (btn instanceof HTMLButtonElement) btn.disabled = false; }
};

const STATUS = { gia_dinh: 'Giả định', tai_lieu: 'Theo tài liệu', xac_nhan: 'Đã xác nhận', kiem_chung: 'Đã kiểm chứng' };
const LABEL = { summary: 'Mô tả', context: 'Bối cảnh', goals: 'Mục tiêu', devices: 'Thiết bị', skill: 'Kinh nghiệm', goal: 'Mục đích', steps: 'Các bước', exceptions: 'Ngoại lệ', frequency: 'Tần suất', severity: 'Mức độ', kind: 'Loại' };
const FIELDS = { persona: ['summary', 'context', 'goals', 'devices', 'skill'], use_case: ['goal', 'steps', 'exceptions', 'frequency'], note: ['severity'], knowledge: ['kind'] };
const CHOICES = { severity: { cao: 'Cao', 'trung bình': 'Trung bình', 'thấp': 'Thấp' }, kind: { fact: 'Sự thật về sản phẩm', rule: 'Quy tắc chung', decision: 'Quyết định đã qua' } };
const NAME = { persona: 'persona', use_case: 'use case', note: 'lưu ý', knowledge: 'kiến thức chung' };
const VERDICT = { dung: 'Đúng', can_sua: 'Cần sửa', sai: 'Sai' };
const show = (k, v) => CHOICES[k]?.[v] ?? v;
const when = (iso) => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const tag = (s) => h(`span.tag.${s}`, {}, STATUS[s]);

let S; // trạng thái chung lấy từ máy chủ
const load = async () => { S = await api('state'); frame(); };
const byId = (id) => S.items.find((i) => i.id === id);
const kids = (id) => S.items.filter((i) => i.parent_id === id);
const personas = () => S.items.filter((i) => i.type === 'persona');

let me = null;
try { me = JSON.parse(localStorage.getItem('me')); } catch { /* chưa lưu hoặc bị chặn */ }

const ui = { persona: null, chat: null, draft: '', test: { persona: null, cases: [], flow: '', goal: '', shots: [] }, run: null };

const PAGES = { 'tu-van': ['Tư vấn', chatPage], kho: ['Kho persona', kbPage], duyet: ['Cần duyệt', reviewPage], test: ['Test luồng', testPage], 'ket-noi': ['Kết nối Claude', connectPage], 'cai-dat': ['Cài đặt', settingsPage] };
const current = () => (PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'tu-van');

function frame() {
  const waiting = S.proposals.length + S.notes.length;
  $('nav').replaceChildren(...Object.entries(PAGES).map(([id, [name]]) => h('a', { href: `#${id}`, 'aria-current': id === current() ? 'page' : null }, name, id === 'duyet' && waiting ? ` (${waiting})` : '')));
  $('me').textContent = me ? `${me.author} · ${me.role}` : 'Bạn là ai?';
  $('notice').replaceChildren(...(S.settings.source === 'none' && current() !== 'cai-dat' ? [h('div', {}, 'Chưa có API key nên AI chưa trả lời được. ', h('a', { href: '#cai-dat' }, 'Nhập key trong Cài đặt'), '. Kho persona vẫn xem và sửa được.')] : []));
}
let pageToken = 0;
async function render() {
  const token = ++pageToken;
  frame();
  const nodes = await PAGES[current()][1]();
  if (token !== pageToken) return;
  // Vẽ lại trang không được làm mất con trỏ của người đang gõ.
  const old = page.contains(document.activeElement) ? document.activeElement : null;
  page.replaceChildren(...[nodes].flat().filter((n) => n != null));
  const same = old?.id && $(old.id);
  if (same) { same.focus(); if (same.matches('textarea,input:not([type=file])')) same.setSelectionRange(old.selectionStart, old.selectionEnd); }
}
const refresh = async () => { await load(); await render(); };

function dialog(...content) { const d = $('dialog'); d.replaceChildren(...content); if (!d.open) d.showModal(); return d; }
const closeDialog = () => $('dialog').close();

function askMe() {
  return new Promise((done) => {
    const name = h('input', { id: 'my-name', required: true, maxLength: 80, value: me?.author ?? '' });
    const role = h('select', { id: 'my-role' }, S.roles.map((r) => h('option', { value: r, selected: r === me?.role }, r)));
    const d = dialog(h('form.stack', { onsubmit: (e) => {
      e.preventDefault();
      if (!name.value.trim()) return;
      me = { author: name.value.trim(), role: role.value };
      try { localStorage.setItem('me', JSON.stringify(me)); } catch { /* chỉ nhớ trong lần mở này */ }
      frame(); closeDialog();
    } }, h('h2', {}, 'Bạn là ai?'), h('p.soft', {}, 'Tên và vị trí được ghi cùng góp ý, để đội biết kiến thức đến từ đâu.'), h('label', {}, 'Tên', name), h('label', {}, 'Vị trí', role), h('div.row', {}, h('button.main', { type: 'submit' }, 'Lưu'))));
    d.addEventListener('close', () => done(me), { once: true });
  });
}
const needMe = async () => { if (!me) await askMe(); if (!me) throw new Error('Cho biết bạn là ai trước đã'); return me; };

// ---------- Kho ----------
function field(k, v = '') {
  const input = CHOICES[k]
    ? h('select', { name: k }, Object.entries(CHOICES[k]).map(([val, text]) => h('option', { value: val, selected: val === v }, text)))
    : h('textarea', { name: k, rows: k === 'steps' ? 4 : 2, value: v });
  return h('label', {}, LABEL[k], input);
}
function editItem(type, parentId, item) {
  const title = h('textarea', { name: 'title', rows: 2, required: true, value: item?.title ?? '' });
  const status = item && h('label', {}, 'Độ tin cậy', h('select', { name: 'status' }, Object.entries(STATUS).map(([k, t]) => h('option', { value: k, selected: k === item.status }, t))));
  dialog(h('form.stack', { onsubmit: act(async (e) => {
    const f = Object.fromEntries(new FormData(e.target));
    const { title: t, status: s, ...data } = f;
    if (item) await api(`items/${item.id}`, 'PATCH', { title: t, data, status: s });
    else { const { author } = await needMeInDialog(); const made = await api('items', 'POST', { type, parent_id: parentId, title: t, data, author }); if (type === 'persona') ui.persona = made.id; }
    closeDialog(); await refresh();
  }) }, h('h2', {}, `${item ? 'Sửa' : 'Thêm'} ${NAME[type]}`), h('label', {}, type === 'note' || type === 'knowledge' ? 'Nội dung' : 'Tên', title), FIELDS[type].map((k) => field(k, item?.data[k])), status,
  h('div.row', {}, h('button.main', { type: 'submit' }, 'Lưu'), h('button', { type: 'button', onclick: closeDialog }, 'Hủy'))));
}
const needMeInDialog = async () => { if (!me) throw new Error('Bấm "Bạn là ai?" ở góc trên để điền tên trước'); return me; };

function removeItem(item) {
  const n = kids(item.id).length;
  dialog(h('div.stack', {}, h('h2', {}, `Bỏ ${NAME[item.type]} này?`), h('p', {}, item.title), n ? h('p', {}, `${n} mục con bên trong cũng bị bỏ theo.`) : null,
    h('div.row', {}, h('button.danger', { type: 'button', onclick: act(async () => { await api(`items/${item.id}`, 'DELETE'); closeDialog(); await refresh(); }) }, 'Bỏ khỏi kho'), h('button', { type: 'button', onclick: closeDialog }, 'Giữ lại'))));
}
function tools(item) {
  return h('div.row', {},
    item.status === 'gia_dinh' || item.status === 'tai_lieu' ? h('button.small', { type: 'button', onclick: act(async () => { await api(`items/${item.id}`, 'PATCH', { status: 'xac_nhan' }); await refresh(); }) }, 'Xác nhận') : null,
    h('button.small', { type: 'button', onclick: () => editItem(item.type, item.parent_id, item) }, 'Sửa'),
    h('button.small.danger', { type: 'button', onclick: () => removeItem(item) }, 'Bỏ'));
}
function proof(item) {
  const list = S.evidence.filter((e) => e.item_id === item.id);
  if (!list.length) return h('p.soft', {}, 'Chưa có bằng chứng');
  return h('details', {}, h('summary.soft', {}, `Bằng chứng (${list.length})`), h('ul', {}, list.map((e) => h('li.soft', {}, `${e.quote}. ${e.author}, ${when(e.created_at)} `, /^https:\/\//.test(e.url) ? h('a', { href: e.url, target: '_blank', rel: 'noreferrer' }, 'Mở nguồn') : null))));
}
const facts = (item) => h('dl', {}, FIELDS[item.type].filter((k) => item.data[k]).flatMap((k) => [h('dt', {}, LABEL[k]), h('dd', {}, show(k, item.data[k]))]));

function kbPage() {
  const list = personas();
  const p = byId(ui.persona) ?? list[0];
  const general = S.items.filter((i) => i.type === 'knowledge');
  return [
    h('h1', {}, 'Kho persona'), h('p.soft', {}, 'Mỗi persona có use case và lưu ý riêng. AI dùng kho này để tư vấn và để đóng vai khi test.'),
    h('div.cols', {},
      h('section.side.stack', {},
        list.map((x) => h('button.pick', { type: 'button', 'aria-pressed': String(x === p), onclick: () => { ui.persona = x.id; render(); } }, h('span', {}, h('b', {}, x.title), h('span.soft', {}, `${kids(x.id).length} use case · ${STATUS[x.status]}`)))),
        h('button', { type: 'button', onclick: () => editItem('persona', null) }, 'Thêm persona')),
      h('section.wide.stack', {},
        p ? [
          h('div.panel.stack', {}, h('div.row', {}, h('h2', {}, p.title), tag(p.status)), facts(p), proof(p), tools(p)),
          kids(p.id).map((u) => h('article.card.stack', {}, h('div.row', {}, h('h2', {}, u.title), tag(u.status)), facts(u), proof(u), tools(u),
            h('div', {}, kids(u.id).map((n) => h('div.note', {}, h('p', {}, n.title), h('div.row', {}, n.data.severity ? h(`span.tag${n.data.severity === 'cao' ? '.cao' : ''}`, {}, `Mức độ ${n.data.severity}`) : null, tag(n.status)), proof(n), tools(n)))),
            h('div.row', {}, h('button.small', { type: 'button', onclick: () => editItem('note', u.id) }, 'Thêm lưu ý')))),
          h('div.row', {}, h('button', { type: 'button', onclick: () => editItem('use_case', p.id) }, 'Thêm use case')),
        ] : h('p', {}, 'Kho chưa có persona nào.'),
        h('div.card', {}, h('h2', {}, 'Kiến thức chung cho mọi persona'), general.map((k) => h('div.note', {}, h('p', {}, k.title), h('div.row', {}, h('span.tag', {}, show('kind', k.data.kind)), tag(k.status)), proof(k), tools(k))),
          h('div.row', {}, h('button.small', { type: 'button', onclick: () => editItem('knowledge', null) }, 'Thêm kiến thức'))))),
  ];
}

// ---------- Ghi chú từ Claude ----------
const KIND = { gop_y: 'Góp ý', quyet_dinh: 'Quyết định', persona: 'Persona', use_case: 'Use case', luu_y: 'Lưu ý' };
const TARGET = { gop_y: ['knowledge', { kind: 'rule' }], quyet_dinh: ['knowledge', { kind: 'decision' }], persona: ['persona', {}], use_case: ['use_case', {}], luu_y: ['note', { severity: 'trung bình' }] };
const PARENT_TYPE = { use_case: 'persona', note: 'use_case' };
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().trim();

const noteText = (n) => [h('p', {}, n.content), n.reason ? h('p', {}, `Lý do: ${n.reason}`) : null,
  h('p.soft', {}, [`${n.author} (${n.role})`, when(n.created_at), n.persona && `persona: ${n.persona}`, n.use_case && `use case: ${n.use_case}`].filter(Boolean).join(' · '))];

/** Người duyệt chọn chỗ đặt và sửa lại câu chữ trước khi ghi chú vào kho. */
function acceptNote(n) {
  const related = byId(n.related_id);
  const [type0, data0] = TARGET[n.kind];
  let type = related ? 'related' : type0;
  const body = h('div.stack');
  const draw = () => {
    const it = type === 'related' ? related : null, t = it ? it.type : type;
    const parents = PARENT_TYPE[t] && !it ? S.items.filter((i) => i.type === PARENT_TYPE[t]) : null;
    const hint = plain(t === 'use_case' ? n.persona : n.use_case);
    const guess = hint && parents?.find((p) => plain(p.title) === hint);
    body.replaceChildren(
      ...(parents ? [h('label', {}, t === 'use_case' ? 'Thuộc persona' : 'Thuộc use case', h('select', { name: 'parent', required: true },
        h('option', { value: '' }, 'Chọn…'), parents.map((p) => h('option', { value: p.id, selected: p === guess }, [byId(p.parent_id)?.title, p.title].filter(Boolean).join(' › ')))))] : []),
      h('label', {}, t === 'note' || t === 'knowledge' ? 'Nội dung' : 'Tên', h('textarea', { name: 'title', rows: 3, required: true, maxLength: 500, value: it ? it.title : n.content })),
      ...FIELDS[t].map((k) => field(k, it ? it.data[k] : t === type0 ? data0[k] : undefined)));
  };
  const where = h('select', { onchange: (e) => { type = e.target.value; draw(); } },
    related ? h('option', { value: 'related' }, `Sửa mục đang có #${related.id}`) : null,
    Object.entries(NAME).map(([k, v]) => h('option', { value: k, selected: k === type }, `Thêm ${v} mới`)));
  draw();
  dialog(h('form.stack', { onsubmit: act(async (e) => {
    const { title, parent, ...data } = Object.fromEntries(new FormData(e.target));
    await api(`notes/${n.id}`, 'POST', { accept: true, title, data, ...(type === 'related' ? { item_id: related.id } : { type, parent_id: parent ? Number(parent) : null }) });
    closeDialog(); await refresh(); toast('Đã đưa vào kho. Claude của mọi người lấy được từ bây giờ.');
  }) }, h('h2', {}, 'Đưa ghi chú vào kho'), h('div.panel.stack', {}, noteText(n)), h('label', {}, 'Cách đưa vào', where), body,
  h('div.row', {}, h('button.main', { type: 'submit' }, 'Đưa vào kho'), h('button', { type: 'button', onclick: closeDialog }, 'Hủy'))));
}
function noteCard(n) {
  const related = byId(n.related_id);
  return h('article.card.stack', {}, h('div.row', {}, h('span.tag', {}, KIND[n.kind])), noteText(n),
    related ? h('p.soft', {}, 'Liên quan tới mục đang có ', h('button.ref', { type: 'button', onclick: () => showItem(related.id) }, `#${related.id}`), ` ${related.title}`) : null,
    h('div.row', {}, h('button.main', { type: 'button', onclick: () => acceptNote(n) }, 'Đưa vào kho'),
      h('button', { type: 'button', onclick: act(async () => { await api(`notes/${n.id}`, 'POST', { accept: false }); await refresh(); }) }, 'Bỏ qua')));
}

// ---------- Kết nối Claude ----------
function showInvite(name, code) {
  const text = `Chào ${name}, đây là cách nối Claude của bạn với kho tri thức CukCuk:
1. Mở https://claude.ai/customize/connectors, chọn Add custom connector.
2. Dán địa chỉ: ${S.connectorUrl}
3. Bấm Connect và nhập mã mời: ${code}
4. Mở dự án Claude của bạn, dán nội dung file cukcuk-ghi-chu.md (gửi kèm) vào phần Instructions.
Mã này là của riêng bạn, đừng chuyển cho người khác. Ghi chú gửi về sẽ có tên bạn và người phụ trách đọc được.`;
  const box = h('textarea', { rows: 11, readOnly: true, value: text, 'aria-label': 'Tin nhắn mời' });
  dialog(h('div.stack', {}, h('h2', {}, `Gửi tin này cho ${name}`), h('p', {}, 'Mã mời chỉ hiện một lần. Mất mã thì thu hồi rồi tạo lại.'), box,
    h('div.row', {}, h('button.main', { type: 'button', onclick: act(async () => { box.select(); await navigator.clipboard.writeText(text); toast('Đã chép'); }) }, 'Chép tin nhắn'), h('button', { type: 'button', onclick: closeDialog }, 'Xong'))));
}
function connectPage() {
  const name = h('input', { id: 'member-name', required: true, maxLength: 80 });
  const role = h('select', { id: 'member-role' }, S.roles.map((r) => h('option', { value: r }, r)));
  return [h('h1', {}, 'Kết nối Claude'), h('p.soft', {}, 'Mọi người vẫn làm việc trong Claude của họ. Ghi chú tự về trang Cần duyệt, kiến thức đã duyệt tự tới Claude của từng người.'),
    S.connectorUrl ? null : h('p.error', { style: 'margin-top:22px' }, 'Connector chưa bật. Đặt PUBLIC_URL theo hướng dẫn trong README rồi khởi động lại.'),
    h('div.cols', {},
      h('section.wide.stack', {}, h('h2', {}, `Đã mời (${S.members.length})`),
        S.members.length ? S.members.map((m) => h('article.card.stack', {}, h('div.row', {}, h('h3', {}, m.name), h('span.tag', {}, m.role)),
          h('p.soft', {}, m.last_used ? `${m.week} ghi chú trong 7 ngày qua. Claude gọi lần cuối ${when(m.last_used)}.` : 'Chưa kết nối.'),
          h('div.row', {}, h('button.small.danger', { type: 'button', onclick: () => dialog(h('div.stack', {}, h('h2', {}, `Thu hồi quyền của ${m.name}?`), h('p', {}, 'Claude của người này mất kết nối ngay. Ghi chú đã gửi vẫn giữ lại.'),
            h('div.row', {}, h('button.danger', { type: 'button', onclick: act(async () => { await api(`members/${m.id}`, 'DELETE'); closeDialog(); await refresh(); }) }, 'Thu hồi'), h('button', { type: 'button', onclick: closeDialog }, 'Giữ lại')))) }, 'Thu hồi'))))
          : h('p.soft', {}, 'Chưa mời ai.')),
      h('section.side.panel.stack', {}, h('form.stack', { onsubmit: act(async () => {
        const who = name.value.trim();
        const { code } = await api('members', 'POST', { name: who, role: role.value });
        await refresh(); showInvite(who, code);
      }) }, h('h2', {}, 'Mời một người'), h('label', {}, 'Tên', name), h('label', {}, 'Vị trí', role), h('div.row', {}, h('button.main', { type: 'submit', disabled: !S.connectorUrl }, 'Tạo mã mời'))),
      h('p', {}, h('a', { href: 'cukcuk-ghi-chu.md', download: 'cukcuk-ghi-chu.md' }, 'Tải file cukcuk-ghi-chu.md'), ' để gửi kèm lời mời.')))];
}

// ---------- Cần duyệt ----------
function reviewPage() {
  const guesses = S.items.filter((i) => i.status === 'gia_dinh');
  const path = (i) => { const up = byId(i?.parent_id); return up ? [...path(up), up.title] : []; };
  return [
    h('h1', {}, 'Cần duyệt'), h('p.soft', {}, 'AI tự ghi điều mới vào kho với nhãn "Giả định". Điều làm thay đổi mục đang có thì chờ bạn quyết định ở đây.'),
    h('div.cols', {},
      h('section.wide.stack', {},
        h('h2', {}, `Ghi chú từ Claude của mọi người (${S.notes.length})`),
        S.notes.length ? S.notes.map(noteCard) : h('p.soft', {}, 'Không có ghi chú nào đang chờ.'),
        h('h2', {}, `Đề xuất thay đổi (${S.proposals.length})`),
        S.proposals.length ? S.proposals.map((p) => { const it = byId(p.item_id); return h('article.card.stack', {},
          h('p.soft', {}, [...path(it), it.title].join(' › ')),
          h('dl', {}, p.title !== it.title ? [h('dt', {}, 'Nội dung mới'), h('dd', {}, p.title)] : [], Object.entries(p.data).filter(([k]) => LABEL[k]).flatMap(([k, v]) => [h('dt', {}, LABEL[k]), h('dd', {}, h('div.soft', {}, `Đang là: ${show(k, it.data[k]) ?? 'chưa có'}`), h('div', {}, `Đổi thành: ${show(k, v)}`))])),
          h('p', {}, `Lý do: ${p.reason}`), h('p.soft', {}, `"${p.quote}" (${p.author})`),
          h('div.row', {}, [['Nhận thay đổi', true], ['Giữ như cũ', false]].map(([t, accept]) => h(`button${accept ? '.main' : ''}`, { type: 'button', onclick: act(async () => { await api(`proposals/${p.id}`, 'POST', { accept }); await refresh(); }) }, t)))); })
          : h('p.soft', {}, 'Không có thay đổi nào đang chờ.'),
        h('h2', {}, `Giả định chưa ai xác nhận (${guesses.length})`),
        guesses.map((i) => h('article.card.stack', {}, h('p.soft', {}, [NAME[i.type], path(i).join(' › ')].filter(Boolean).join(' · ')), h('h3', {}, i.title), facts(i), proof(i), tools(i)))),
      h('section.side.panel.stack', {},
        h('h2', {}, 'Đúc rút'),
        h('p', {}, S.pending ? `Có ${S.pending} câu hỏi và góp ý mới chưa được học.` : 'Chưa có gì mới để học.'),
        h('p.soft', {}, S.lastLearn ? `Lần gần nhất: ${when(S.lastLearn)}` : 'Chưa đúc rút lần nào.', ' AI tự làm mỗi tối nếu ứng dụng đang chạy.'),
        S.learnError ? h('p.error', {}, `Lần gần nhất bị lỗi: ${S.learnError}`) : null,
        h('button.main', { type: 'button', disabled: !S.pending, onclick: act(async (e) => {
          e.currentTarget.textContent = 'Đang đúc rút…';
          try { const r = await api('learn', 'POST', {}); toast(r.empty ? 'Không có gì mới' : `Đã thêm ${r.added} mục, ${r.proposed} đề xuất chờ duyệt`); } finally { await refresh(); }
        }) }, 'Đúc rút ngay'),
        S.questions.length ? [h('h3', {}, 'AI đang muốn hỏi đội'), h('ul', {}, S.questions.map((q) => h('li', {}, q))), h('p.soft', {}, 'Trả lời ở trang Tư vấn, AI sẽ ghi vào kho ở lần đúc rút sau.')] : null)),
  ];
}

// ---------- Tư vấn ----------
function showItem(id) {
  const i = byId(id);
  if (!i) return toast(`Kho không có mục #${id}. AI có thể đã dẫn sai.`);
  dialog(h('div.stack', {}, h('p.soft', {}, `#${i.id} · ${NAME[i.type]}`), h('div.row', {}, h('h2', {}, i.title), tag(i.status)), facts(i), proof(i), h('div.row', {}, h('button', { type: 'button', onclick: closeDialog }, 'Đóng'))));
}
/** Hiện chữ đậm và biến [#12] thành nút mở mục trong kho. */
const rich = (text) => text.split(/(\*\*[^*\n]+\*\*|\[#\d+(?:,\s*#\d+)*\])/).flatMap((part) => {
  if (/^\*\*.+\*\*$/.test(part)) return h('strong', {}, part.slice(2, -2));
  if (/^\[#\d/.test(part)) return [...part.matchAll(/#(\d+)/g)].map(([, id]) => h('button.ref', { type: 'button', onclick: () => showItem(Number(id)) }, `#${id}`));
  return part;
});

function feedbackBar(target, targetId, issueIndex, done) {
  const box = h('div.stack');
  const sent = (v) => box.replaceChildren(h('p.soft', {}, `Đã ghi: ${VERDICT[v]}. AI sẽ học ở lần đúc rút tới.`));
  if (done) { sent(done); return box; }
  const send = async (verdict, reason) => { const who = await needMe(); await api('feedback', 'POST', { target, target_id: targetId, issue_index: issueIndex, verdict, reason, ...who }); sent(verdict); await load(); };
  const ask = (verdict) => {
    const why = h('textarea', { rows: 2, required: true, 'aria-label': 'Vì sao?' });
    box.replaceChildren(h('form.stack', { onsubmit: act(() => send(verdict, why.value)) }, h('label', {}, verdict === 'sai' ? 'Vì sao sai?' : 'Nên sửa thế nào, vì sao?', why), h('div.row', {}, h('button.small', { type: 'submit' }, 'Gửi góp ý'))));
    why.focus();
  };
  box.append(h('div.row', {}, h('button.small', { type: 'button', onclick: act(() => send('dung', '')) }, 'Đúng'), h('button.small', { type: 'button', onclick: () => ask('can_sua') }, 'Cần sửa'), h('button.small', { type: 'button', onclick: () => ask('sai') }, 'Sai')));
  return box;
}

async function chatPage() {
  const [convs, msgs] = await Promise.all([api('conversations'), ui.chat ? api(`conversations/${ui.chat}`) : []]);
  const log = h('div.stack', {}, msgs.map((m) => (m.role === 'user' ? h('div.msg.user', {}, m.content) : h('div.stack', {}, h('div.msg', {}, rich(m.content)), feedbackBar('message', m.id, null, m.verdict)))));
  const intro = h('div.stack', {}, h('p', {}, 'Mô tả bài toán hoặc dán yêu cầu vào đây. Ví dụ:'), ['Thiết kế lại luồng xóa món đã bán thì nên làm thế nào?', 'Viết tiêu chí nghiệm thu cho nhập khẩu thực đơn từ Excel', 'Cập nhật giá hàng loạt dễ sai ở đâu nhất?'].map((q) => h('button.pick', { type: 'button', onclick: () => { input.value = q; ui.draft = q; input.focus(); } }, q)));
  if (!msgs.length) log.append(intro);
  const input = h('textarea', { id: 'ask', rows: 3, required: true, maxLength: 20000, value: ui.draft, 'aria-label': 'Câu hỏi', placeholder: 'Hỏi về thực đơn, món, combo…', oninput: () => { ui.draft = input.value; }, onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) input.form.requestSubmit(); } });
  const send = act(async () => {
    const message = input.value.trim();
    if (!message) return;
    if (ui.sending) return toast('Đợi AI trả lời xong câu trước');
    const who = await needMe();
    ui.sending = true;
    intro.remove();
    const mine = h('div.msg.user', {}, message), reply = h('div.msg.soft', {}, 'AI đang xem kho và suy nghĩ…');
    log.append(mine, reply);
    input.value = ''; ui.draft = '';
    try {
      const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversation_id: ui.chat, message, ...who }) });
      if (!res.ok) throw new Error((await res.json()).error);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '', text = '', end = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const parts = buf.split('\n\n');
        buf = parts.pop();
        for (const p of parts) {
          const m = JSON.parse(p.slice(6));
          if (m.error) throw new Error(m.error);
          if (m.text) { text += m.text; reply.className = 'msg'; reply.replaceChildren(...rich(text)); }
          if (m.done) end = m;
        }
      }
      if (!end) throw new Error('Kết nối bị ngắt giữa chừng. Thử gửi lại.');
      ui.chat = end.conversation_id;
      await load();
      if (current() === 'tu-van') await render();
    } catch (e) { mine.remove(); reply.remove(); input.value = message; ui.draft = message; throw e; } finally { ui.sending = false; }
  });
  return [
    h('h1', {}, 'Tư vấn'), h('p.soft', {}, 'AI trả lời theo kho persona và dẫn mục đã dùng. Góp ý của bạn là thứ giúp AI tốt lên.'),
    h('div.cols', {},
      h('section.wide.stack', {}, log, h('form.stack', { onsubmit: send }, input, h('div.row', {}, h('button.main', { type: 'submit' }, 'Gửi'), h('span.soft', {}, 'Ctrl + Enter để gửi nhanh')))),
      h('section.side.stack', {}, h('button', { type: 'button', onclick: () => { ui.chat = null; ui.draft = ''; render(); } }, 'Cuộc trao đổi mới'),
        convs.map((c) => h('button.pick', { type: 'button', 'aria-pressed': String(c.id === ui.chat), onclick: () => { ui.chat = c.id; render(); } }, h('span', {}, c.title, h('span.soft', {}, `${c.author} · ${when(c.created_at)}`)))))),
  ];
}

// ---------- Test luồng ----------
/** Thu nhỏ ảnh trước khi gửi: đủ nét để đọc chữ, nhẹ hơn nhiều so với ảnh gốc. */
async function shrink(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(`Không đọc được ảnh ${file.name}`); });
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.88);
  return { name: file.name, url, data: url.split(',')[1] };
}

async function testPage() {
  if (ui.run) return runPage();
  const t = ui.test, list = personas();
  const p = byId(t.persona) ?? list[0];
  if (!p) return [h('h1', {}, 'Test luồng'), h('p', {}, 'Kho chưa có persona. Thêm ở trang Kho persona trước.')];
  t.persona = p.id;
  const cases = kids(p.id);
  t.cases = t.cases.filter((id) => cases.some((c) => c.id === id));
  const chosen = cases.filter((c) => t.cases.includes(c.id));
  const notes = chosen.flatMap((c) => kids(c.id));
  const runs = await api('runs');
  const addFiles = act(async (e) => {
    const room = 12 - t.shots.length, files = [...e.target.files];
    if (files.length > room) toast('Mỗi lượt tối đa 12 ảnh, các ảnh thừa đã được bỏ');
    for (const f of files.slice(0, room)) t.shots.push(await shrink(f));
    render();
  });
  return [
    h('h1', {}, 'Test luồng với persona'), h('p.soft', {}, 'Chọn một người dùng và việc họ cần làm. AI chỉ đóng đúng vai đó.'),
    h('div.cols', {},
      h('section.side.stack', {}, h('div', {}, h('h2', {}, 'Đóng vai ai?'), h('p.soft', {}, 'Một persona cho mỗi lượt')),
        list.map((x) => h('button.pick', { type: 'button', 'aria-pressed': String(x === p), onclick: () => { t.persona = x.id; t.cases = []; render(); } }, h('span', {}, h('b', {}, x.title), h('span.soft', {}, x.data.summary ?? ''), tag(x.status))))),
      h('section.mid.stack', {}, h('div', {}, h('h2', {}, 'Họ cần làm gì?'), h('p.soft', {}, 'Chọn được nhiều use case')),
        cases.length ? cases.map((c) => { const on = t.cases.includes(c.id); return h('button.pick', { type: 'button', 'aria-pressed': String(on), onclick: () => { t.cases = on ? t.cases.filter((i) => i !== c.id) : [...t.cases, c.id]; render(); } }, h('span.box', { 'aria-hidden': 'true' }, on ? '✓' : ''), h('span', {}, h('b', {}, c.title), h('span.soft', {}, c.data.goal ?? ''))); }) : h('p.soft', {}, 'Persona này chưa có use case.'),
        h('button', { type: 'button', onclick: () => editItem('use_case', p.id) }, 'Thêm use case còn thiếu')),
      h('form.mid.panel.stack', { onsubmit: act(async () => {
        const who = await needMe();
        const { id } = await api('runs', 'POST', { persona_id: p.id, use_case_ids: t.cases, flow: t.flow, goal: t.goal, author: who.author, screens: t.shots.map((s) => ({ media_type: 'image/jpeg', data: s.data })) });
        ui.run = id; render();
      }) }, h('h2', {}, 'Đề bài cho AI'), h('p', {}, 'Đóng vai ', h('strong', {}, p.title.toLowerCase()), p.data.context ? `. ${p.data.context}.` : '.'),
        chosen.length ? [h('div', {}, h('h3', {}, 'Việc phải làm'), h('ul', {}, chosen.map((c) => h('li', {}, c.title)))), notes.length ? h('div', {}, h('h3', {}, 'Tiêu chí chấm'), h('ul', {}, notes.map((n) => h('li', {}, n.title)))) : h('p.soft', {}, 'Chưa có lưu ý để làm tiêu chí chấm.')] : h('p.soft', {}, 'Chọn ít nhất một use case.'),
        h('label', {}, 'Luồng cần test', h('input', { id: 'flow', required: true, maxLength: 300, value: t.flow, placeholder: 'Ví dụ: Xóa món đã bán trên web quản lý', oninput: (e) => { t.flow = e.target.value; } })),
        h('label', {}, 'Mục tiêu của lượt test (không bắt buộc)', h('textarea', { id: 'goal', rows: 2, maxLength: 1000, value: t.goal, oninput: (e) => { t.goal = e.target.value; } })),
        h('div.drop.stack', {}, h('label', {}, 'Ảnh màn hình, theo đúng thứ tự thao tác', h('input', { id: 'shots', type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, onchange: addFiles })),
          h('p.soft', {}, 'Che thông tin khách hàng trước khi thêm. Ảnh được gửi tới dịch vụ AI.'),
          h('div.shots', {}, t.shots.map((s, i) => h('figure', {}, h('img', { src: s.url, alt: `Màn hình ${i + 1}` }), h('figcaption', {}, `Màn hình ${i + 1}`), h('div.row', {}, i ? h('button.small', { type: 'button', 'aria-label': `Đưa màn hình ${i + 1} lên trước`, onclick: () => { t.shots.splice(i - 1, 0, ...t.shots.splice(i, 1)); render(); } }, '←') : null, h('button.small.danger', { type: 'button', onclick: () => { t.shots.splice(i, 1); render(); } }, 'Bỏ')))))),
        h('button.main', { type: 'submit', disabled: !t.cases.length || !t.shots.length }, 'Chạy thử luồng'))),
    runs.length ? h('section.stack', { style: 'margin-top:36px' }, h('h2', {}, 'Các lượt đã chạy'), runs.map((r) => h('button.pick', { type: 'button', onclick: () => { ui.run = r.id; render(); } }, h('span', {}, h('b', {}, r.flow), h('span.soft', {}, `${byId(r.persona_id)?.title ?? 'Persona đã bỏ'} · ${{ running: 'đang chạy', failed: 'bị lỗi', done: r.report?.completed }[r.state]} · ${r.author} · ${when(r.created_at)}`))))) : null,
  ];
}

async function runPage() {
  const r = await api(`runs/${ui.run}`);
  const head = [h('p', {}, h('button.small', { type: 'button', onclick: () => { ui.run = null; render(); } }, 'Quay lại chọn persona')), h('h1', { style: 'margin-top:16px' }, r.flow),
    h('p.soft', {}, `Vai: ${byId(r.persona_id)?.title ?? 'persona đã bỏ'} · ${r.use_case_ids.map((i) => byId(i)?.title ?? 'use case đã bỏ').join(', ')} · ${r.screens} màn hình`)];
  if (r.state === 'running') {
    const token = pageToken;
    setTimeout(() => { if (token === pageToken && current() === 'test' && ui.run === r.id) render().catch((e) => toast(e.message)); }, 3000);
    return [...head, h('p', { style: 'margin-top:24px', role: 'status' }, 'AI đang đóng vai và đi qua từng màn hình. Việc này có thể mất vài phút, bạn chuyển trang khác cũng được.')];
  }
  if (r.state === 'failed') return [...head, h('p.error', { style: 'margin-top:24px' }, r.error)];
  const { report: rep } = r;
  return [...head, h('div.cols', {},
    h('section.wide.stack', {}, h('h2', {}, rep.issues.length ? `${rep.issues.length} vấn đề tìm thấy` : 'Không thấy vấn đề nào'),
      rep.issues.map((x, i) => h('article.card.stack', {}, h('h3', {}, x.title), h('div.row', {}, h(`span.tag${x.severity === 'cao' ? '.cao' : ''}`, {}, `Mức độ ${x.severity}`), h('span.tag', {}, `Tin cậy ${x.confidence}`), h('span.tag', {}, `Màn hình ${x.screen}`)),
        h('dl', {}, h('dt', {}, 'Tái hiện'), h('dd', {}, x.reproduce), h('dt', {}, 'Gợi ý sửa'), h('dd', {}, x.suggestion), byId(x.note_id) ? [h('dt', {}, 'Lưu ý bị vi phạm'), h('dd', {}, byId(x.note_id).title)] : []), feedbackBar('issue', r.id, i))),
      h('p.soft', {}, 'Đây là kết quả AI đóng vai, dùng để lọc lỗi sớm. Vẫn cần thử với người dùng thật trước khi kết luận.')),
    h('section.mid.panel.stack', {}, h('h2', {}, `Kết quả: ${rep.completed}`), h('p', {}, rep.summary), h('h3', {}, 'Từng bước'), h('ol', {}, rep.steps.map((s) => h('li', {}, `${s.action} (màn hình ${s.screen})`, h('div.soft', {}, `${s.hesitated ? 'Do dự: ' : ''}"${s.thought}"`)))),
      rep.missing.length ? [h('h3', {}, 'Chưa kiểm tra được vì thiếu'), h('ul', {}, rep.missing.map((m) => h('li', {}, m)))] : null))];
}

// ---------- Cài đặt ----------
function settingsPage() {
  const s = S.settings;
  const key = h('input', { id: 'api-key', type: 'password', autocomplete: 'off', placeholder: 'sk-ant-…' });
  const model = h('select', { id: 'model' }, s.models.map((m) => h('option', { value: m, selected: m === s.model }, { 'claude-opus-5-6': 'Claude Opus 5.6 (kỹ hơn)', 'claude-sonnet-5-6': 'Claude Sonnet 5.6 (rẻ hơn)' }[m] ?? m)));
  const out = h('p', { role: 'status' });
  return [h('h1', {}, 'Cài đặt'), h('p.soft', {}, 'Cả đội dùng chung một API key. Key nằm trên máy chủ và không hiện lại trên trình duyệt.'),
    h('form.stack', { style: 'max-width:560px;margin-top:22px', onsubmit: act(async () => {
      S.settings = await api('settings', 'PUT', { model: model.value, ...(key.value.trim() ? { apiKey: key.value.trim() } : {}) });
      frame(); toast('Đã lưu'); await render();
    }) },
      h('p', {}, { saved: `Đang dùng key đã lưu, kết thúc bằng ${s.hint}.`, env: 'Đang dùng key đặt sẵn trên máy chủ.', none: 'Chưa có key.' }[s.source]),
      h('label', {}, s.source === 'saved' ? 'Thay key khác' : 'API key của Claude', key),
      h('p.soft', {}, 'Tạo key tại ', h('a', { href: 'https://platform.claude.com', target: '_blank', rel: 'noreferrer' }, 'platform.claude.com'), '. Phí tính theo lượng dùng, tách riêng với gói Claude cá nhân.'),
      h('label', {}, 'Mô hình', model),
      h('div.row', {}, h('button.main', { type: 'submit' }, 'Lưu'),
        h('button', { type: 'button', onclick: act(async () => { out.className = ''; out.textContent = 'Đang kiểm tra…'; try { out.textContent = `Kết nối tốt, dùng ${(await api('settings/test', 'POST', {})).model}.`; } catch (e) { out.className = 'error'; out.textContent = e.message; } }) }, 'Kiểm tra kết nối'),
        s.source === 'saved' ? h('button.danger', { type: 'button', onclick: act(async () => { S.settings = await api('settings', 'PUT', { apiKey: null }); await render(); }) }, 'Xóa key') : null), out)];
}

$('me').addEventListener('click', askMe);
addEventListener('hashchange', () => refresh().catch((e) => toast(e.message)));
refresh().catch((e) => page.replaceChildren(h('p.error', {}, e.message)));
