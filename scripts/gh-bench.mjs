// GitHub 加速镜像并行测速：先 HEAD 探活测延迟，再对前 N 名用真实文件测下载速度。
// 镜像表取自 https://www.moretools.app/zh-CN/github-proxy 并合并多个开源镜像表（2026-12-24，146 个）。
import { readFileSync } from 'node:fs';
const MIRRORS = JSON.parse(readFileSync(new URL('./mirrors.json', import.meta.url), 'utf8'));
const HEAD_TIMEOUT = 5000;
const SPEED_TIMEOUT = 12000;
const PROBE_CONCURRENCY = 20;   // 并发太高会把自己打挂（站点限流），分批更稳
const SPEED_CONCURRENCY = 4;

const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > -1 ? process.argv[i + 1] : d;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pool(items, limit, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += limit) {
    const batch = items.slice(i, i + limit);
    out.push(...await Promise.all(batch.map(fn)));
  }
  return out;
}

async function probe(url) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), HEAD_TIMEOUT);
  try {
    const r = await fetch(url, { method: 'HEAD', signal: ctl.signal, redirect: 'follow' });
    clearTimeout(timer);
    return { ms: Date.now() - t0, status: r.status };
  } catch {
    clearTimeout(timer);
    return { ms: null, status: 0 };
  }
}

async function speed(mirror, target) {
  const url = mirror.replace(/\/$/, '') + '/' + target;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), SPEED_TIMEOUT);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) { clearTimeout(timer); return { kbps: null, ms: Date.now() - t0, status: r.status }; }
    let bytes = 0;
    const reader = r.body.getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
    }
    clearTimeout(timer);
    const ms = Date.now() - t0;
    return { kbps: Math.round(bytes / 1024 / (ms / 1000)), ms, bytes };
  } catch {
    clearTimeout(timer);
    return { kbps: null, ms: Date.now() - t0 };
  }
}

const top = Number(arg('--top', '15'));
const speedN = Number(arg('--speed', '0'));
const all = process.argv.includes('--all');
// 测速目标要够大才有意义（>100KB），否则量到的全是握手时间
const target = arg('--url', 'https://raw.githubusercontent.com/twbs/bootstrap/main/dist/css/bootstrap.min.css');

const results = await pool(MIRRORS, PROBE_CONCURRENCY, async (m) => ({ mirror: m, ...(await probe(m)) }));
const alive = results.filter((r) => r.ms !== null).sort((a, b) => a.ms - b.ms);
console.log('可用镜像 ' + alive.length + '/' + MIRRORS.length);
console.log('--- 延迟 TOP ' + (all ? alive.length : top) + ' ---');
alive.slice(0, all ? alive.length : top).forEach((r, i) => console.log(String(i + 1).padStart(2) + '. ' + String(r.ms).padStart(5) + ' ms  ' + r.mirror));

let best = alive[0];
if (speedN > 0 && alive.length) {
  await sleep(1200);
  const cands = alive.slice(0, speedN);
  console.log('--- 下载速度测试（目标 ' + target + '）---');
  const sp = await pool(cands, SPEED_CONCURRENCY, async (c) => ({ mirror: c.mirror, ...(await speed(c.mirror, target)) }));
  sp.sort((a, b) => (b.kbps || -1) - (a.kbps || -1));
  sp.forEach((r, i) => console.log(String(i + 1).padStart(2) + '. ' + String(r.kbps == null ? 'FAIL' : r.kbps + ' KB/s').padStart(12) + '  ' + r.mirror));
  const win = sp.find((r) => r.kbps);
  if (win) best = alive.find((a) => a.mirror === win.mirror);
}
if (best) {
  console.log('--- 最快镜像 ---');
  console.log(best.mirror);
  console.log('拼好的链接: ' + best.mirror.replace(/\/$/, '') + '/' + target);
}