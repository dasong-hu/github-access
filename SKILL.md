---
name: github-access
description: |
  在本机访问 GitHub 时使用：提供经实测的 GitHub 加速镜像表（146 个）与「找镜像」工具——
  探测哪些镜像真能取到指定文件，按延迟或真实速度排序，直接给出可复制的镜像链接。
  Use when the task needs a GitHub mirror that actually works for a given file:
  picking a fast mirror for a release asset / raw file / archive on this machine.
  本 Skill 只负责找源与拼链接，不含下载器；下载交给浏览器或任意下载器。
---

# GitHub 找镜像（本机实测）

## 实测结论（2026-12-21 ~ 12-25，Windows，无本地代理，WLAN）

本机到 GitHub 的线路存在**时段性黑洞**：同一 URL 连续请求会整段超时，过一阵又恢复；
因此不要靠改 hosts 固定 IP（坏窗口里换 IP 一样超时），也不要用 SSH（本机没装 git，ssh.github.com:443 不通）。

| 端点 | 直连表现 | 走镜像 |
|---|---|---|
| github.com 网页 / release 附件 / archive | 时快时慢，坏窗口整段超时 | 拼镜像前缀可用 |
| raw.githubusercontent.com | 坏窗口超时 / 连接重置 | gh-proxy、jsdelivr 稳定 |
| api.github.com | 稳定 ~0.37s | 直连即可 |
| gist.github.com / ssh.github.com:443 | 不可用 | gist 内容取 raw 再拼前缀 |

## 主功能：找镜像（给链接，下载交给别的工具）

脚本：`scripts/gh-mirror.mjs`（Node 18+，无依赖）。

```powershell
# 探所有镜像，按延迟排序，打印最佳镜像 + 拼好的链接
node C:\Users\1\.minimax\skills\github-access\scripts\gh-mirror.mjs <GitHubURL>

# 加上真实下载速度测试（前 5 名），更准，但要多等十几秒
node C:\Users\1\.minimax\skills\github-access\scripts\gh-mirror.mjs <GitHubURL> --speed 5

# JSON 输出（给界面或脚本用）
node C:\Users\1\.minimax\skills\github-access\scripts\gh-mirror.mjs <GitHubURL> --json --top 10
```

探测方式：146 个镜像**全并发**，拿**目标文件本身**当探针（`Range: bytes=0-1023`），
拿到响应头立刻掐断正文，超时 2.5s —— 实测整轮约 **2.7 秒**。
探针用文件而不是镜像根路径：根路径能 HEAD 不代表它真能取到你要的那个文件。

### 桌面界面：GitHub找镜像.lnk

桌面快捷方式 **GitHub找镜像** 指向 `scripts/gh-mirror-gui.ps1`：
粘贴 GitHub 链接 → 点【找镜像】→ 顶部显示**最佳镜像链接**，点【复制链接】直接进剪贴板，
下面列出其他可用镜像及其延迟 / 速度。

- 快捷方式：`%USERPROFILE%\Desktop\GitHub找镜像.lnk`
- 测试模式：`pwsh -STA -File scripts\gh-mirror-gui.ps1 -Url <链接> -AutoClose -LogFile <日志>`

### 手动横向对比（按需跑，不是必经步骤）

`scripts/gh-bench.mjs`：镜像 HEAD 延迟榜 + 真实下载速度榜，可指定目标文件。

```powershell
node C:\Users\1\.minimax\skills\github-access\scripts\gh-bench.mjs --top 8 --speed 6
node C:\Users\1\.minimax\skills\github-access\scripts\gh-bench.mjs --speed 8 --url <GitHubURL>
node C:\Users\1\.minimax\skills\github-access\scripts\gh-bench.mjs --all
```

### 不用脚本时的规则

- 网页 / release / archive：原 URL 前面拼 `https://gh-proxy.com/`，例如
  `https://gh-proxy.com/https://github.com/owner/repo/archive/refs/heads/main.tar.gz`
- raw 文件：`https://fastly.jsdelivr.net/gh/owner/repo@ref/path`（备选 `testingcf.jsdelivr.net`）
- api.github.com 优先直连
- 镜像只换传输链路，返回内容与直连逐字节一致（raw / release zip / archive 已对过 SHA256）

## 镜像表

`scripts/mirrors.json` 共 **146 个** GitHub 加速镜像：

- 115 个取自 https://www.moretools.app/zh-CN/github-proxy （2026-12-24 抽取）
- 另 31 个合并自 XIU2/UserScript、DevvveQ/WeQ、WurstBClient、github-king 等开源镜像表
- 已剔除 `example.com` / `github.com` / `greasyfork.org` / `raw.githubusercontent.com`
  及 5 个 jsdelivr 域名——它们不支持「前缀 + 原URL」用法

**不做常驻监控。** 镜像可达性每分每秒都在变，缓存下来的健康度很快就过期；
所以只在真要用的时候现场探一次。探针全并发（一次 146 个一起打）只取首字节、不读正文、不重试。

## GitHub 认证与发布（本机长期凭据，2026-12-23）

令牌已用 **Windows DPAPI** 加密存于 `C:\Users\1\.github-credentials\github_token.dpapi`（仅当前 Windows 账户可解）。
本机**没有 git、没有 gh**，走 GitHub REST API 即可完成一切仓库操作。

```powershell
node C:\Users\1\.minimax\skills\github-access\scripts\gh-auth.mjs user            # 当前登录用户名
node C:\Users\1\.minimax\skills\github-access\scripts\gh-auth.mjs publish <目录> <仓库名> [public|private]
```

- 凭据读取顺序：`GITHUB_TOKEN` 环境变量 → `GH_TOKEN` → 已登录的 `gh` → DPAPI 文件。
- `publish` 会：建仓库（不存在时）→ 建 blob/tree → 根提交 → 强制更新 `main`。**会覆盖 main 历史**。
- 令牌失效（401）时：让用户在 https://github.com/settings/tokens 生成新的 classic token（勾 `repo`），
  再用 `ConvertTo-SecureString '<明文>' -AsPlainText -Force | ConvertFrom-SecureString` 重新加密覆盖该文件。
- 令牌已经出现在聊天记录里，建议换发一枚新的；旧令牌可在 settings 页一键作废。

## 注意

- 镜像是第三方公益服务，随时可能下线；每次都现场探，不缓存健康度。
- 镜像只加速**文件传输**，不代理网页渲染，也**不支持私有仓库的认证流量**：
  不要经镜像提交带凭据的操作（push、带 token 的 API）。
- 探测用的是目标文件本身，**不下载完整文件**（只取前 1KB）。
