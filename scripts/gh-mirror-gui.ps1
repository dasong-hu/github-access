param([string]$Url = '', [switch]$AutoClose, [string]$LogFile = '')

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$scriptPath = 'C:\Users\1\.minimax\skills\github-access\scripts\gh-mirror.mjs'
$script:proc = $null
$script:outTask = $null
$script:errTask = $null
$script:autoClose = [bool]$AutoClose

function Append-Line([string]$line) {
  if ($LogFile) { try { [System.IO.File]::AppendAllText($LogFile, $line + [Environment]::NewLine, [System.Text.Encoding]::UTF8) } catch {} }
}

function Copy-Text([string]$t) {
  try { [System.Windows.Forms.Clipboard]::SetText($t); return $true } catch {}
  try { Set-Clipboard -Value $t; return $true } catch {}
  return $false
}

$form = New-Object System.Windows.Forms.Form
$form.Text = 'GitHub 找镜像 · 探出哪个镜像能下，复制链接即可'
$form.Size = New-Object System.Drawing.Size(820, 560)
$form.MinimumSize = New-Object System.Drawing.Size(640, 420)
$form.StartPosition = 'CenterScreen'
$form.BackColor = [System.Drawing.Color]::FromArgb(32, 33, 36)

$lbl = New-Object System.Windows.Forms.Label
$lbl.Text = '把 GitHub 链接粘到这里（例如 https://github.com/xxx/releases/download/v1.0/file.exe ）'
$lbl.ForeColor = [System.Drawing.Color]::White
$lbl.Location = New-Object System.Drawing.Point(14, 12)
$lbl.AutoSize = $true
$form.Controls.Add($lbl)

$txtUrl = New-Object System.Windows.Forms.TextBox
$txtUrl.Location = New-Object System.Drawing.Point(14, 38)
$txtUrl.Width = 792
$txtUrl.Anchor = 'Top,Left,Right'
$txtUrl.Font = New-Object System.Drawing.Font('Consolas', 10)
$txtUrl.Text = $Url
$form.Controls.Add($txtUrl)

$btn = New-Object System.Windows.Forms.Button
$btn.Text = '找镜像'
$btn.Location = New-Object System.Drawing.Point(14, 74)
$btn.Size = New-Object System.Drawing.Size(110, 32)
$btn.BackColor = [System.Drawing.Color]::FromArgb(138, 180, 248)
$btn.FlatStyle = 'Flat'
$form.Controls.Add($btn)

$chk = New-Object System.Windows.Forms.CheckBox
$chk.Text = '同时测速前 5 名（准一些，要多等十几秒）'
$chk.ForeColor = [System.Drawing.Color]::LightGray
$chk.Location = New-Object System.Drawing.Point(136, 82)
$chk.AutoSize = $true
$form.Controls.Add($chk)

$lblStatus = New-Object System.Windows.Forms.Label
$lblStatus.Text = '等待粘贴链接…'
$lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(180, 200, 230)
$lblStatus.Location = New-Object System.Drawing.Point(520, 82)
$lblStatus.AutoSize = $true
$lblStatus.Anchor = 'Top,Right'
$form.Controls.Add($lblStatus)

$lblBest = New-Object System.Windows.Forms.Label
$lblBest.Text = '最佳镜像链接（复制后粘到浏览器 / 下载器即可）：'
$lblBest.ForeColor = [System.Drawing.Color]::White
$lblBest.Location = New-Object System.Drawing.Point(14, 120)
$lblBest.AutoSize = $true
$form.Controls.Add($lblBest)

$txtBest = New-Object System.Windows.Forms.TextBox
$txtBest.Location = New-Object System.Drawing.Point(14, 142)
$txtBest.Size = New-Object System.Drawing.Size(792, 28)
$txtBest.Anchor = 'Top,Left,Right'
$txtBest.ReadOnly = $true
$txtBest.BackColor = [System.Drawing.Color]::FromArgb(24, 24, 27)
$txtBest.ForeColor = [System.Drawing.Color]::FromArgb(138, 180, 248)
$txtBest.Font = New-Object System.Drawing.Font('Consolas', 10)
$form.Controls.Add($txtBest)

$btnCopy = New-Object System.Windows.Forms.Button
$btnCopy.Text = '复制链接'
$btnCopy.Location = New-Object System.Drawing.Point(14, 180)
$btnCopy.Size = New-Object System.Drawing.Size(110, 30)
$btnCopy.Enabled = $false
$btnCopy.FlatStyle = 'Flat'
$form.Controls.Add($btnCopy)

$lblList = New-Object System.Windows.Forms.Label
$lblList.Text = '其他可用镜像（按延迟排序）：'
$lblList.ForeColor = [System.Drawing.Color]::White
$lblList.Location = New-Object System.Drawing.Point(14, 220)
$lblList.AutoSize = $true
$form.Controls.Add($lblList)

$lst = New-Object System.Windows.Forms.TextBox
$lst.Location = New-Object System.Drawing.Point(14, 244)
$lst.Size = New-Object System.Drawing.Size(792, 280)
$lst.Anchor = 'Top,Bottom,Left,Right'
$lst.Multiline = $true
$lst.ScrollBars = 'Vertical'
$lst.ReadOnly = $true
$lst.BackColor = [System.Drawing.Color]::FromArgb(24, 24, 27)
$lst.ForeColor = [System.Drawing.Color]::FromArgb(210, 210, 210)
$lst.Font = New-Object System.Drawing.Font('Consolas', 9)
$form.Controls.Add($lst)

function Start-Find {
  if ($script:proc -and -not $script:proc.HasExited) { return }
  $u = $txtUrl.Text.Trim()
  if ($u -notmatch '^https?://') {
    $lblStatus.Text = '请先粘贴一个 http(s) 链接'
    return
  }
  $btn.Enabled = $false
  $btnCopy.Enabled = $false
  $lst.Clear()
  $txtBest.Clear()
  $lblStatus.Text = '正在探测 146 个镜像…'

  $args = '"' + $scriptPath + '" "' + $u + '" --json --top 10'
  if ($chk.Checked) { $args += ' --speed 5' }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = 'node.exe'
  $psi.Arguments = $args
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true

  $p = New-Object System.Diagnostics.Process
  $p.StartInfo = $psi
  $p.Start() | Out-Null
  # 管道必须抽干：Windows 匿名管道只有 4~8KB，写满会把这个子进程堵死
  $script:outTask = $p.StandardOutput.ReadToEndAsync()
  $script:errTask = $p.StandardError.ReadToEndAsync()
  $script:proc = $p
  Append-Line "=== 找镜像：$u"
}

$btn.Add_Click({ Start-Find })

$btnCopy.Add_Click({
  if (Copy-Text $txtBest.Text) { $lblStatus.Text = '链接已复制 ✓' } else { $lblStatus.Text = '复制失败，请手动全选复制' }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 250
$timer.Add_Tick({
  if (-not ($script:proc -and $script:proc.HasExited)) { return }
  $code = $script:proc.ExitCode
  $script:proc = $null
  $btn.Enabled = $true
  $err = ''
  try { $err = $script:errTask.Result } catch {}
  $out = ''
  try { $out = $script:outTask.Result } catch {}
  Append-Line "退出码 $code"
  if ($err.Trim()) { Append-Line $err.Trim() }
  if ($code -ne 0 -or -not $out.Trim()) {
    $lblStatus.Text = '失败'
    $lst.AppendText(($err.Trim() ? $err.Trim() : "node 退出码 $code"))
    Append-Line '=== 结束：失败'
    if ($script:autoClose) { $form.Close() }
    return
  }
  try {
    $r = $out | ConvertFrom-Json
  } catch {
    $lblStatus.Text = '结果解析失败'
    Append-Line '=== 结束：结果解析失败'
    if ($script:autoClose) { $form.Close() }
    return
  }
  if (-not $r.list -or $r.list.Count -eq 0) {
    $lblStatus.Text = '没有镜像能取到这个文件'
    $lst.AppendText('146 个镜像全都取不到这个文件。可能是文件太大、镜像没同步，或者需要换直连线路。')
    Append-Line '=== 结束：无可用镜像'
    if ($script:autoClose) { $form.Close() }
    return
  }
  $txtBest.Text = $r.list[0].url
  $btnCopy.Enabled = $true
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.AppendLine(('可用镜像 {0}/{1} 个，探测用时 {2}ms' -f $r.alive, $r.total, $r.probeMs))
  [void]$sb.AppendLine('')
  $i = 0
  foreach ($m in $r.list) {
    $i++
    $line = '{0,2}. {1,5} ms  {2}' -f $i, $m.ms, $m.mirror
    if ($m.kbps -gt 0) { $line += ('   {0} KB/s' -f $m.kbps) }
    [void]$sb.AppendLine($line)
    [void]$sb.AppendLine('    ' + $m.url)
  }
  $lst.Text = $sb.ToString()
  $lblStatus.Text = ('完成 ✓ 共 {0} 个可用' -f $r.alive)
  Append-Line ('=== 最佳：' + $r.list[0].url)
  Append-Line ('=== 结束：完成，共 ' + $r.alive + ' 个可用')
  if ($script:autoClose) { $form.Close() }
})
$timer.Start()

$form.Add_Shown({
  if (-not [string]::IsNullOrWhiteSpace($txtUrl.Text)) {
    $txtUrl.SelectAll()
    if ($script:autoClose) { Start-Find } else { $btn.Focus() }
  } else { $txtUrl.Focus() }
})

[void]$form.ShowDialog()
