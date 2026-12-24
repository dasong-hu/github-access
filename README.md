# github-access

本机的 GitHub **找镜像**工具：探出哪些加速镜像真能取到你指定的文件，
按延迟（或真实下载速度）排序，直接给出**可复制的镜像链接**。
下载交给浏览器或任意下载器——这里只管找源。

## 设计原则

**不常驻监控。** 镜像可达性每分每秒都在变，定时探测出的结论很快过期；
所以只在真要用的时候**现场探一次**，和
[MoreTools 的 GitHub 文件加速器](https://www.moretools.app/zh-CN/github-proxy)
那种「打开页面顺手测一下、用的时候直接用最快那个」的思路一致。

## 快速使用

```powershell
# 探所有镜像，按延迟排序，打印最佳镜像 + 拼好的链接
node scripts/gh-mirror.mjs <GitHubURL>

# 加上真实下载速度测试（前 5 名），更准但慢十几秒
node scripts/gh-mirror.mjs <GitHubURL> --speed 5

# JSON 输出（给界面或脚本用）
node scripts/gh-mirror.mjs <GitHubURL> --json --top 10
```

输出示例：

```
可用镜像 48/146 个，探测用时 2747ms
 1.   695 ms  https://gh.catmak.name
 2.   815 ms  https://rapidgit.jjda.de5.net
 ...
--- 最佳镜像 ---
https://gh.catmak.name
拼好的链接: https://gh.catmak.name/https://github.com/owner/repo/releases/download/v1.0/file.exe
```

## 探测方式

146 个镜像**全并发**，拿**目标文件本身**当探针（`Range: bytes=0-1023`），
拿到响应头立刻掐断正文，超时 2.5s —— 实测整轮约 **2.7 秒**。

探针用文件而不是镜像根路径：根路径能 HEAD 不代表它真能取到你要的那个文件。

## 桌面界面

桌面快捷方式 **GitHub找镜像**（`%USERPROFILE%\Desktop\GitHub找镜像.lnk`）指向
`scripts/gh-mirror-gui.ps1`：粘贴 GitHub 链接 → 点【找镜像】→ 顶部显示**最佳镜像链接**，
点【复制链接】直接进剪贴板，下面列出其他可用镜像及其延迟 / 速度。

## 手动横向对比（按需跑）

```powershell
node scripts/gh-bench.mjs --top 8 --speed 6           # 延迟榜 + 真实下载速度榜
node scripts/gh-bench.mjs --speed 8 --url <GitHubURL> # 指定文件测速
node scripts/gh-bench.mjs --all                      # 列出全部可达镜像
```

## 镜像表

`scripts/mirrors.json` 共 **146 个** GitHub 加速镜像：

- 115 个取自 https://www.moretools.app/zh-CN/github-proxy （2026-12-24 抽取）
- 另 31 个合并自 XIU2/UserScript、DevvveQ/WeQ、WurstBClient、github-king 等开源镜像表
- 已剔除 `example.com` / `github.com` / `greasyfork.org` / `raw.githubusercontent.com`
  及 5 个 jsdelivr 域名——它们不支持「前缀 + 原URL」用法

## 不用脚本时的规则

- 网页 / release / archive：原 URL 前拼 `https://gh-proxy.com/`
- raw 文件：`https://fastly.jsdelivr.net/gh/owner/repo@ref/path`（备选 `testingcf.jsdelivr.net`）
- api.github.com 优先直连
- 镜像只换传输链路，返回内容与直连逐字节一致（raw / release zip / archive 已对过 SHA256）

## GitHub 认证与发布

令牌以 **Windows DPAPI** 加密存于 `C:\Users\1\.github-credentials\github_token.dpapi`（仅当前 Windows 账户可解）。
本机**没有 git、没有 gh**，走 GitHub REST API 完成一切仓库操作。

```powershell
node scripts/gh-auth.mjs user                                   # 当前登录用户名
node scripts/gh-auth.mjs publish <目录> <仓库名> [public|private]
```

- 凭据读取顺序：`GITHUB_TOKEN` 环境变量 -> `GH_TOKEN` -> 已登录的 `gh` -> DPAPI 文件。
- `publish` 会：建仓库（不存在时）-> 建 blob/tree -> 根提交 -> 强制更新 `main`。**会覆盖 main 历史**。
- 令牌失效（401）时：在 https://github.com/settings/tokens 生成新的 classic token（勾 `repo`），
  再用 `ConvertTo-SecureString '<明文>' -AsPlainText -Force | ConvertFrom-SecureString` 重新加密覆盖该文件。

## 已知限制

- `github.com` / `raw.githubusercontent.com` 直连在本机会整段超时（DNS 被污染 + SNI 封锁）；
  镜像只加速**文件传输**，不代理网页渲染，也**不支持私有仓库的认证流量**。
- 镜像是第三方公益服务，随时可能下线；每次都现场探，不缓存健康度。
- 探测只取目标文件的前 1KB，**不下载完整文件**。

## 目录

| 文件 | 说明 |
|---|---|
| `scripts/gh-mirror.mjs` | 找镜像核心：探测 + 排序 + 拼链接（JSON / 表格两种输出） |
| `scripts/gh-mirror-gui.ps1` | 桌面界面：找镜像并复制最佳链接 |
| `scripts/gh-bench.mjs` | 手动横向测速对比工具 |
| `scripts/gh-auth.mjs` | 认证与仓库发布（GitHub API） |
| `scripts/mirrors.json` | 146 个镜像源 |
