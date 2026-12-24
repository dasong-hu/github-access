// 找镜像：给一个 GitHub URL，探出哪些镜像真能取到它，按延迟（可选真实速度）排序，给出拼好的链接。
// 用法: node gh-mirror.mjs <GitHubURL> [--speed N] [--top N] [--json]
import { readFileSync } from 'node:fs';

const MIRRORS = JSON.parse(readFileSync(new URL('./mirrors.json', import.meta.url), 'utf8'));
const PROBE_TIMEOUT = 2500;   // 探测只取首字节，2.5s 足够
const SPEED_TIMEOUT = 12000;  // 真实速度测试要久一点

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);
const trimSlash = (s) => (s.endsWith('/') ? s.slice(0, -1) : s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 拿目标文件本身当探针：镜像根路径能 HEAD 不代表它真能取到这个文件
async function probe(prefix, target) {
  const t0 = Date.now();
  try {
    const res = await fetch(prefix + target, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
      redirect: 'follow',
      headers: { Range: 'bytes=0-1023' },
    });
    if (!res.ok && res.status !== 206) throw new Error('HTTP ' + res.status);
    try { await res.body?.cancel(); } catch {}
    return { ms: Date.now() - t0 };
  } catch {
    return null;
  }
}

// 真实下载速度：读 12 秒内能拿到多少字节
async function speed(prefix, target) {
  const t0 = Date.now();
  try {
    const res = await fetch(prefix + target, {
      signal: AbortSignal.timeout(SPEED_TIMEOUT),
      redirect: 'follow',
    });
    if (!res.ok) return { kbps: 0 };
    let bytes = 0;
    const reader = res.body.getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (Date.now() - t0 > SPEED_TIMEOUT - 1500) break;
    }
    const ms = Math.max(1, Date.now() - t0);
    return { kbps: Math.round(bytes / 1024 / (ms / 1000)) };
  } catch {
    return { kbps: 0 };
  }
}

const target = process.argv[2];
if (!target || !/^https?:\/\//.test(target)) {
  console.error('用法: node gh-mirror.mjs <GitHubURL> [--speed N] [--top N] [--json]');
  process.exit(2);
}
const speedN = Number(arg('--speed', '0'));
const topN = Number(arg('--top', '8'));
const json = has('--json');

const t0 = Date.now();
const probed = await Promise.all(MIRRORS.map((m) => probe(trimSlash(m) + '/', target).then((r) => (r ? { mirror: m, ms: r.ms } : null))));
const alive = probed.filter(Boolean).sort((a, b) => a.ms - b.ms);

let list = alive;
if (speedN > 0 && alive.length) {
  await sleep(1200);
  const cands = alive.slice(0, speedN);
  const sped = await Promise.all(cands.map(async (c) => ({ ...c, ...(await speed(trimSlash(c.mirror) + '/', target)) })));
  list = sped.filter((r) => r.kbps > 0).sort((a, b) => b.kbps - a.kbps);
  for (const c of sped) if (!c.kbps) list.push(c);
}

const out = list.map((r) => ({
  mirror: trimSlash(r.mirror),
  ms: r.ms,
  kbps: r.kbps ?? 0,
  url: trimSlash(r.mirror) + '/' + target,
}));

if (json) {
  console.log(JSON.stringify({ target, alive: alive.length, total: MIRRORS.length, probeMs: Date.now() - t0, list: out.slice(0, topN) }, null, 2));
} else {
  console.log('可用镜像 ' + alive.length + '/' + MIRRORS.length + ' 个，探测用时 ' + (Date.now() - t0) + 'ms');
  out.slice(0, topN).forEach((r, i) => {
    console.log(String(i + 1).padStart(2) + '. ' + String(r.ms).padStart(5) + ' ms  ' + (r.kbps ? String(r.kbps).padStart(6) + ' KB/s  ' : '') + r.mirror);
  });
  if (out[0]) {
    console.log('--- 最佳镜像 ---');
    console.log(out[0].mirror);
    console.log('拼好的链接: ' + out[0].url);
  } else {
    console.log('没有镜像能取到这个文件');
  }
}
