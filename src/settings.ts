import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { MODELS, type AiConfig } from './ai.ts';

/** Cài đặt lưu trên máy chủ. Key không bao giờ được gửi ngược về trình duyệt. */
export class Settings {
  private saved: { apiKey?: string; model?: string } = {};
  constructor(private readonly path: string) {
    if (existsSync(path)) this.saved = JSON.parse(readFileSync(path, 'utf8'));
  }

  get config(): AiConfig { return { apiKey: this.saved.apiKey, model: this.saved.model ?? MODELS[0] }; }

  get view() {
    const fromEnv = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
    const source = this.saved.apiKey ? 'saved' : fromEnv ? 'env' : 'none';
    return { source, hint: this.saved.apiKey ? `…${this.saved.apiKey.slice(-4)}` : '', model: this.config.model, models: MODELS };
  }

  update(patch: { apiKey?: string | null; model?: string }) {
    if (patch.model !== undefined) this.saved.model = patch.model;
    if (patch.apiKey === null) delete this.saved.apiKey;
    else if (patch.apiKey) this.saved.apiKey = patch.apiKey;
    writeFileSync(this.path, JSON.stringify(this.saved), { mode: 0o600 });
    chmodSync(this.path, 0o600);
  }
}
