import { DatabaseSync } from 'node:sqlite';
import { knowledge, personas } from './seed.ts';

export type ItemType = 'persona' | 'use_case' | 'note' | 'knowledge';
export const STATUSES = ['gia_dinh', 'tai_lieu', 'xac_nhan', 'kiem_chung'] as const;
export type Status = (typeof STATUSES)[number];
export interface Item {
  id: number; type: ItemType; parent_id: number | null; title: string;
  data: Record<string, string>; status: Status; created_at: string; updated_at: string;
}
export interface Evidence { id: number; item_id: number; quote: string; author: string; url: string; created_at: string }
export interface Proposal { id: number; item_id: number; title: string; data: Record<string, string>; reason: string; quote: string; author: string; created_at: string }

/** Loại ghi chú gửi từ Claude của từng người. */
export const NOTE_KINDS = { gop_y: 'góp ý', quyet_dinh: 'quyết định', persona: 'persona', use_case: 'use case', luu_y: 'lưu ý' } as const;
export type NoteKind = keyof typeof NOTE_KINDS;
export interface Note {
  id: number; member_id: number; kind: NoteKind; content: string; reason: string; persona: string; use_case: string;
  related_id: number | null; state: 'pending' | 'approved' | 'rejected' | 'withdrawn'; item_id: number | null; created_at: string; author: string; role: string;
}
export interface Member { id: number; name: string; role: string; created_at: string; last_used: string | null; week: number }

/** Trường được phép có của từng loại mục. */
export const FIELDS: Record<ItemType, string[]> = {
  persona: ['summary', 'context', 'goals', 'devices', 'skill'],
  use_case: ['goal', 'steps', 'exceptions', 'frequency'],
  note: ['severity'],
  knowledge: ['kind'],
};
/** Loại mục cha bắt buộc của từng loại. */
export const PARENT: Record<ItemType, ItemType | null> = { persona: null, use_case: 'persona', note: 'use_case', knowledge: null };

/** Lỗi do dữ liệu người dùng gửi, nội dung hiện thẳng cho họ. */
export class InputError extends Error {}

type Row = Record<string, string | number | null>;

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, parent_id INTEGER REFERENCES items(id),
        title TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS evidence (
        id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL REFERENCES items(id),
        quote TEXT NOT NULL, author TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, author TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL REFERENCES conversations(id),
        role TEXT NOT NULL, content TEXT NOT NULL, author TEXT NOT NULL, learned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, target_id INTEGER NOT NULL, issue_index INTEGER,
        verdict TEXT NOT NULL, reason TEXT NOT NULL, author TEXT NOT NULL, role TEXT NOT NULL,
        learned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS proposals (
        id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL REFERENCES items(id), title TEXT NOT NULL,
        data TEXT NOT NULL, reason TEXT NOT NULL, quote TEXT NOT NULL, author TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, persona_id INTEGER NOT NULL REFERENCES items(id), use_case_ids TEXT NOT NULL,
        flow TEXT NOT NULL, goal TEXT NOT NULL, screens INTEGER NOT NULL, state TEXT NOT NULL,
        report TEXT, error TEXT, author TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS members (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT NOT NULL, code_hash TEXT NOT NULL UNIQUE,
        revoked INTEGER NOT NULL DEFAULT 0, last_used TEXT, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, member_id INTEGER NOT NULL REFERENCES members(id), kind TEXT NOT NULL,
        content TEXT NOT NULL, reason TEXT NOT NULL, persona TEXT NOT NULL, use_case TEXT NOT NULL,
        related_id INTEGER REFERENCES items(id), state TEXT NOT NULL DEFAULT 'pending', item_id INTEGER REFERENCES items(id), created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth_clients (id TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth_grants (
        hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client_id TEXT NOT NULL, member_id INTEGER NOT NULL REFERENCES members(id),
        data TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    // Lượt test chạy dở khi máy chủ tắt thì không thể tiếp tục.
    this.db.prepare(`UPDATE runs SET state = 'failed', error = 'Máy chủ khởi động lại khi đang chạy. Hãy chạy lại.' WHERE state = 'running'`).run();
    if (!this.getMeta('seeded')) this.tx(() => { this.seed(); this.setMeta('seeded', now()); });
  }

  all<T>(sql: string, ...args: (string | number | null)[]): T[] { return this.db.prepare(sql).all(...args) as T[]; }
  one<T>(sql: string, ...args: (string | number | null)[]): T | undefined { return this.db.prepare(sql).get(...args) as T | undefined; }
  run(sql: string, ...args: (string | number | null)[]): number { return Number(this.db.prepare(sql).run(...args).lastInsertRowid); }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try { const out = fn(); this.db.exec('COMMIT'); return out; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  getMeta(key: string): string | undefined { return this.one<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value; }
  setMeta(key: string, value: string) { this.run('INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value); }

  items(): Item[] { return this.all<Row>('SELECT * FROM items WHERE archived = 0 ORDER BY id').map(toItem); }
  item(id: number): Item | undefined { const r = this.one<Row>('SELECT * FROM items WHERE id = ? AND archived = 0', id); return r && toItem(r); }

  addItem(type: ItemType, parentId: number | null, title: string, data: Record<string, string>, status: Status): number {
    const need = PARENT[type];
    if (need && (parentId === null || this.item(parentId)?.type !== need)) throw new InputError(`Mục loại ${type} cần thuộc về một ${need} đang có`);
    if (!title.trim()) throw new InputError('Thiếu tiêu đề');
    const t = now();
    return this.run('INSERT INTO items (type, parent_id, title, data, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
      type, need ? parentId : null, title.trim(), JSON.stringify(pick(type, data)), status, t, t);
  }

  updateItem(id: number, patch: { title?: string; data?: Record<string, string>; status?: Status }): Item {
    const it = this.item(id);
    if (!it) throw new InputError('Không tìm thấy mục này');
    const title = patch.title?.trim() || it.title;
    const data = { ...it.data, ...pick(it.type, patch.data ?? {}) };
    this.run('UPDATE items SET title = ?, data = ?, status = ?, updated_at = ? WHERE id = ?', title, JSON.stringify(data), patch.status ?? it.status, now(), id);
    return this.item(id)!;
  }

  /** Ẩn mục cùng các mục con, giữ lại trong cơ sở dữ liệu để còn tra lịch sử. */
  archive(id: number) {
    this.tx(() => {
      const tree = `WITH RECURSIVE t(id) AS (SELECT ? UNION SELECT i.id FROM items i JOIN t ON i.parent_id = t.id)`;
      this.run(`${tree} UPDATE proposals SET state = 'rejected' WHERE state = 'pending' AND item_id IN (SELECT id FROM t)`, id);
      this.run(`${tree} UPDATE items SET archived = 1 WHERE id IN (SELECT id FROM t)`, id);
    });
  }

  addEvidence(itemId: number, quote: string, author: string, url = '') {
    this.run('INSERT INTO evidence (item_id, quote, author, url, created_at) VALUES (?,?,?,?,?)', itemId, quote, author, url, now());
  }
  evidence(): Evidence[] { return this.all<Evidence>('SELECT * FROM evidence ORDER BY id'); }

  proposals(): Proposal[] {
    return this.all<Row>(`SELECT * FROM proposals WHERE state = 'pending' ORDER BY id`).map((r) => ({ ...r, data: JSON.parse(String(r.data)) }) as unknown as Proposal);
  }

  members(): Member[] {
    return this.all<Member>(`SELECT id, name, role, created_at, last_used,
      (SELECT COUNT(*) FROM notes n WHERE n.member_id = members.id AND n.state != 'withdrawn' AND n.created_at >= ?) AS week
      FROM members WHERE revoked = 0 ORDER BY id`, new Date(Date.now() - 7 * 86400_000).toISOString());
  }
  member(id: number): Member | undefined { return this.members().find((m) => m.id === id); }

  notes(where: string, ...args: (string | number)[]): Note[] {
    return this.all<Note>(`SELECT n.*, m.name AS author, m.role FROM notes n JOIN members m ON m.id = n.member_id WHERE ${where} ORDER BY n.id`, ...args);
  }
  /** Trả về null nếu người này đã gửi đúng nội dung đó rồi. */
  addNote(memberId: number, n: Pick<Note, 'kind' | 'content' | 'reason' | 'persona' | 'use_case' | 'related_id'>): number | null {
    if (this.one('SELECT id FROM notes WHERE member_id = ? AND content = ?', memberId, n.content)) return null;
    return this.run('INSERT INTO notes (member_id, kind, content, reason, persona, use_case, related_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
      memberId, n.kind, n.content, n.reason, n.persona, n.use_case, n.related_id, now());
  }

  private seed() {
    const doc = 'Tài liệu CukCuk';
    const add = (type: ItemType, parent: number | null, title: string, data: Record<string, string>, src?: string) => {
      const id = this.addItem(type, parent, title, data, src ? 'tai_lieu' : 'gia_dinh');
      if (src) this.addEvidence(id, 'Rút từ bài hướng dẫn sử dụng', doc, src);
      return id;
    };
    for (const p of personas) {
      const { title, cases, src, ...data } = p;
      // Chân dung luôn là giả định: tài liệu chỉ nói vai trò, không nói bối cảnh hay thói quen.
      const pid = add('persona', null, title, data);
      if (src) this.addEvidence(pid, 'Tài liệu chỉ nêu vai trò này khai báo thực đơn. Bối cảnh và thói quen là suy đoán', doc, src);
      for (const c of cases) {
        const { title: ct, notes, src: cs, ...cd } = c;
        const cid = add('use_case', pid, ct, cd, cs);
        for (const n of notes) add('note', cid, n.text, { severity: n.severity }, n.src);
      }
    }
    for (const k of knowledge) add('knowledge', null, k.title, { kind: k.kind }, k.src);
  }
}

export const now = () => new Date().toISOString();
const toItem = (r: Row): Item => ({ ...r, data: JSON.parse(String(r.data)) }) as unknown as Item;
const pick = (type: ItemType, data: Record<string, string>) =>
  Object.fromEntries(FIELDS[type].filter((k) => typeof data[k] === 'string' && data[k].trim()).map((k) => [k, data[k]!.trim()]));
