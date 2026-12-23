import { existsSync, mkdirSync } from 'node:fs';
import { createApp } from './app.ts';
import { Store } from './db.ts';
import { Settings } from './settings.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const password = process.env.APP_PASSWORD || undefined;
const publicUrl = process.env.PUBLIC_URL || undefined;
const learnHour = Number(process.env.LEARN_HOUR || 22);
const localOnly = host === '127.0.0.1' || host === 'localhost';

if (!localOnly && !password) {
  console.error('Mở cho máy khác truy cập thì phải đặt APP_PASSWORD, nếu không ai cũng dùng được API key của bạn.');
  process.exit(1);
}

mkdirSync('data', { recursive: true });
const store = new Store('data/app.db');
const { app, learnNow } = createApp(store, new Settings('data/settings.json'), { password, localOnly, publicUrl });

app.listen(port, host, (err) => {
  if (err) { console.error(`Không mở được cổng ${port}: ${err.message}`); process.exit(1); }
  console.log(`Trợ lý sản phẩm đang chạy tại http://${localOnly ? 'localhost' : host}:${port}`);
  if (publicUrl) console.log(`Địa chỉ connector cho Claude: ${new URL('/mcp', publicUrl).href}`);
});

// Đúc rút mỗi ngày một lần, sau giờ LEARN_HOUR.
setInterval(() => {
  const d = new Date();
  const today = d.toDateString();
  if (d.getHours() < learnHour || store.getMeta('last_auto') === today) return;
  store.setMeta('last_auto', today);
  learnNow().then((r) => console.log('Đúc rút hằng ngày:', r), () => console.error('Đúc rút hằng ngày lỗi:', store.getMeta('learn_error')));
}, 60_000);
