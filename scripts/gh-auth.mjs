// GitHub 认证工具：令牌以 Windows DPAPI 加密存放于 C:/Users/1/.github-credentials/github_token.dpapi
// 用法:
//   node gh-auth.mjs token                          打印明文令牌（供脚本调用，不要打印到终端）
//   node gh-auth.mjs user                           打印登录用户名
//   node gh-auth.mjs publish <目录> <仓库名> [public|private]
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';

const CRED = 'C:/Users/1/.github-credentials/github_token.dpapi';

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  try { return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim(); } catch {}
  if (!existsSync(CRED)) throw new Error('没有可用凭据：' + CRED + ' 不存在，也没有 GITHUB_TOKEN / 已登录的 gh');
  const out = execFileSync('pwsh.exe', ['-NoProfile', '-Command',
    "$s=ConvertTo-SecureString (Get-Content -Raw '" + CRED + "'); [System.Net.NetworkCredential]::new('', $s).Password"],
    { encoding: 'utf8' });
  return out.trim();
}

const H = () => ({ Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'mcode-gh-auth' });

async function api(method, url, body) {
  const r = await fetch('https://api.github.com' + url, {
    method,
    headers: body ? { ...H(), 'Content-Type': 'application/json' } : H(),
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  const j = t ? JSON.parse(t) : null;
  if (!r.ok) throw new Error(method + ' ' + url + ' -> ' + r.status + ' ' + ((j && j.message) || t));
  return j;
}

async function publish(srcDir, repoName, visibility) {
  const owner = (await api('GET', '/user')).login;
  const base = owner + '/' + repoName;
  let repo;
  try { repo = await api('GET', '/repos/' + base); console.log('仓库已存在: ' + repo.full_name); }
  catch { repo = await api('POST', '/user/repos', { name: repoName, private: visibility === 'private' }); console.log('已创建仓库: ' + repo.full_name); }
  try { await api('GET', '/repos/' + base + '/contents/.bootstrap'); }
  catch { await api('PUT', '/repos/' + base + '/contents/.bootstrap', { message: 'bootstrap', content: Buffer.from('bootstrap').toString('base64'), branch: 'main' }); }
  const files = [];
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) walk(p); else files.push(p);
    }
  })(srcDir);
  const tree = [];
  for (const f of files) {
    const rel = relative(srcDir, f).split(sep).join('/');
    const b = await api('POST', '/repos/' + base + '/git/blobs', { content: readFileSync(f).toString('base64'), encoding: 'base64' });
    tree.push({ path: rel, mode: '100644', type: 'blob', sha: b.sha });
  }
  const t = await api('POST', '/repos/' + base + '/git/trees', { tree });
  const c = await api('POST', '/repos/' + base + '/git/commits', { message: 'Publish', tree: t.sha, parents: [] });
  try { await api('POST', '/repos/' + base + '/git/refs', { ref: 'refs/heads/main', sha: c.sha }); }
  catch { await api('PATCH', '/repos/' + base + '/git/refs/heads/main', { sha: c.sha, force: true }); }
  console.log('DONE ' + repo.html_url);
}

const cmd = process.argv[2];
try {
  if (cmd === 'token') { process.stdout.write(token()); }
  else if (cmd === 'user') { console.log((await api('GET', '/user')).login); }
  else if (cmd === 'publish') {
    const [dir, name, vis = 'public'] = process.argv.slice(3);
    if (!dir || !name) { console.error('用法: node gh-auth.mjs publish <目录> <仓库名> [public|private]'); process.exitCode = 2; }
    else await publish(dir, name, vis);
  } else {
    console.error('用法: node gh-auth.mjs token|user|publish <目录> <仓库名> [public|private]');
    process.exitCode = 2;
  }
} catch (e) {
  console.error('错误: ' + e.message);
  process.exitCode = 1;
}
