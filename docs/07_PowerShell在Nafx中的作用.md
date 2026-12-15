# 07 · PowerShell 在 Nafx 中的主要作用

> 这一篇回答一个问题：**为什么整个 Nafx 是用 PowerShell 写的，它到底承担了哪些活？**
> 结论：PowerShell 在 Nafx 里不是"一个脚本语言"，而是**运行时、工具实现语言、技能语言、编排器、Web 后端、安全防线**六位一体。

---

## 一、为什么是 PowerShell：不是偏好，是约束

README 里写得很直白：

> 我翻过 188 个开源 agent harness，绝大多数要 Python、Node 或者 Docker。
> 不是"不想用 Python"，是**目标机器装不了**。
> 办公室淘汰的四核老机器、家里人用的笔记本——它们没有开发环境，但一样需要一个能整理文件、算表格的助手。

目标机器的画像：

```
Windows 10（可能是 LTSC / 精简版）
没有 Python、没有 Node、没有 Docker
没有管理员权限装东西
8 GB 内存，纯 CPU
```

Windows 上唯一"一定存在、一定可执行、能力又足够"的东西就是 **PowerShell**。

这就决定了整个技术选型：

| 需求 | PowerShell 怎么满足 |
|---|---|
| 读写文件 | `Get-Content` / `Set-Content` / `[IO.File]` |
| 跑外部程序 | `&` / `Start-Process` |
| HTTP 服务 | `System.Net.HttpListener`（系统自带） |
| JSON | `ConvertFrom-Json` / `ConvertTo-Json`（内置） |
| 压缩 | `System.IO.Compression`（.NET 内置） |
| 进程 / 服务 / 计划任务 | `Get-Process` / `Get-Service` / `schtasks` |
| 网络 | `Invoke-WebRequest` / `TcpClient` |
| 哈希 | `Get-FileHash` |

**一个依赖都不用装。**

---

## 二、六个角色，逐个说

### 角色一：系统的运行时（进程管理）

`Nafx.bat` 只是壳，真正干活的是几个 `.ps1`：

```bat
:: Nafx.bat 大致做的事
powershell -ExecutionPolicy Bypass -File "Agent monitor.ps1"
powershell -ExecutionPolicy Bypass -File "launcher.ps1"
powershell -ExecutionPolicy Bypass -File "monitor.ps1"
```

- `launcher.ps1` 负责：读 config → 调内存脚本算 context → `Start-Process llama-server.exe` → 压低进程优先级到 BelowNormal → 后台预热 → 挂 watchdog
- `monitor.ps1` 负责：起 `HttpListener`（8090）、维护队列、每 60 秒 tick 调度
- 每个任务：`Start-Process powershell -File agent.ps1 -Mode ... -Reasoning ...`

**压低优先级这一手很关键**：`llama-server` 吃满 4 核时，如果还是 Normal 优先级，面板和系统会一起卡。设成 BelowNormal，用户还能正常点鼠标。

---

### 角色二：66 个工具的实现语言

`agent/tools.ps1`（3289 行）里，每个工具就是一个 `switch` 分支：

```powershell
switch ($Name) {
  'write_file'  { ... [IO.File]::WriteAllText(...) ... }
  'read_file'   { ... Get-Content -Raw ... }
  'list_dir'    { ... Get-ChildItem ... }
  'run_cmd'     { ... & cmd /c $Command ... }
  ...
}
```

为什么用 PowerShell 实现而不是调外部 exe：

- **零依赖**：不需要 `jq`、`7z`、`curl`
- **对象化输出**：`Get-ChildItem | Measure-Object` 直接出数字
- **同一个语言写工具和安全检查**，不用跨语言传参

举三个真实例子：

**① `xlsx_to_csv` 不用装 Excel**——纯 PowerShell 解 zip + 解析 XML：

```
.xlsx 本质是个 zip
  └─ xl/worksheets/sheet1.xml   ← 单元格数据
  └─ xl/sharedStrings.xml       ← 共享字符串
```

用 `System.IO.Compression.ZipFile` 打开，读 XML，拼 CSV。**不需要 Excel，不需要任何库。**

**② `run_js` 不用装 Node**——直接调系统自带的 `cscript.exe` + JScript 引擎。

**③ `zip_list` 不用装 7-Zip**——`System.IO.Compression.ZipFile` 读条目列表。

---

### 角色三：29 个技能的实现语言

`skills/` 下 29 个 `.ps1`，每个是一个"验证过的做法"：

```powershell
# skills/find_duplicates.ps1（示意）
param([string]$Path = '.')

Get-ChildItem $Path -File -Recurse |
  Get-FileHash -Algorithm MD5 |
  Group-Object Hash |
  Where-Object Count -gt 1 |
  ForEach-Object { $_.Group.Path }
```

**为什么技能必须用 PowerShell 写死**：

| | 让模型自己写 | 用技能库 |
|---|---|---|
| 找重复文件 | 700 秒，超时，结果错 | 204 秒，结果对 |

模型自己写会犯的错：用哈希当键存文件名（同哈希互相覆盖）、发现不了自己的 bug、干脆放弃计划改成手动读文件。
**这不是提示词能修的，是模型规模的问题。** 所以把"怎么干"提前写成脚本，模型只负责挑。

---

### 角色四：编排与调度

| 脚本 | 干什么 | 关键实现 |
|---|---|---|
| `launcher.ps1` | 起模型服务、调参、预热、挂 watchdog | `Start-Process`、`/props` 读真实上下文 |
| `scripts/watchdog.ps1` | 面板挂了拉起来；每 60 秒跑一次调度 tick | 不新开常驻进程 |
| `scripts/scheduler.ps1` | 读 `jobs.json`，判断该不该触发 | 定时 / 健康探针 / 冷却 |
| `scripts/nafx-memory.ps1` | 按可用内存自动降 context | 实测反推的常量表 |
| `scripts/nafx-warmup.ps1` | 重放 `last-request.json` 预热 | 复刻 tools 定义，让前缀命中 |
| `agent/autopilot.ps1` | 自主模式（干 10/30/60/120 分钟） | 自己派任务 |
| `scripts/gateway.ps1` + `gateway.js` | 反向代理（默认不启动） | Node 写的主代理 + PS 启动器 |

**调度器的三个设计约束**（都是踩过坑才写进去的）：

1. 面板自己请求自己会死锁 → 面板内部一律直接调 `Add-QueueItem`，不走 HTTP
2. 读追加中的文件会卡死面板 → 用 `FileStream + FileShare.ReadWrite` 读全文再取尾部
3. `Invoke-RestMethod -Body <字符串>` 在 PS 5.1 会按本地代码页编码 → 必须 `[Text.Encoding]::UTF8.GetBytes($body)`

---

### 角色五：Web 后端（面板 API）

`monitor.ps1` 用 `System.Net.HttpListener` 起了一个 HTTP 服务——**不依赖 IIS、不依赖 Node**。

```powershell
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:8090/")
$listener.Start()
while ($listener.IsListening) {
  $ctx = $listener.GetContext()          # 阻塞，单线程
  switch ($ctx.Request.Url.AbsolutePath) {
    '/'            { 返回 dashboard.html }
    '/api/state'    { 返回 state + session + queue }
    '/api/run'      { 把任务塞进 queue.json }
    '/api/admin'    { Start-Process -Verb RunAs 重启面板 }
  }
}
```

**单线程是刻意的**：老机器上多线程 HTTP 服务反而容易抢 CPU。代价是所有 API 必须"快进快出"，任何阻塞操作都会卡住全站——这就是"面板自己请求自己会死锁"那个坑的来源。

---

### 角色六：安全防线（这是 PowerShell 最不可替代的地方）

Nafx 的三层防线，前两层都是 PowerShell 实现的：

```
第一层  Test-IsProtectedPath   只允许动工作区和桌面        ⭐⭐⭐ 强
第二层  Test-ScriptSafety      24–33 条规则，黑名单         ⭐⭐ 中
第三层  模型自觉               4B 模型不可靠                ⭐ 弱
```

#### 防线 1：路径沙箱 `Resolve-AiPath`

位置：`agent/tools.ps1:199–218`

逻辑：

```
输入相对路径
  ↓
拼到 workspace 根目录
  ↓
Resolve-Path 规范化（处理 .. 和符号链接）
  ↓
判断结果是否仍在 workspace（或桌面）内
  ↓ 是                    ↓ 否
放行                    报错"路径越界"
```

实测效果：

| 动作 | 结果 |
|---|---|
| `read_file C:\Windows\win.ini` | ❌ 被拒：路径越界 |
| `run_ps Get-Content 'C:\Windows\win.ini'` | ✅ **成功**（这是已知漏洞 F1） |

**第一层是关键**：就算模型写出恶意脚本，也跑不到系统目录。

#### 防线 2：脚本安全检查 `Test-ScriptSafety`

位置：`agent/tools.ps1:322`，调用点 `:2132`（write_script）、`:2548`、`editor.ps1:368`

作用对象：`write_script` / `write_skill` / 编辑器保存

规则覆盖（24 条左右）：

- 删盘：`Format-Volume`、`Remove-Item C:\ -Recurse`
- 关机重启：`shutdown`、`Restart-Computer`
- 改注册表：`reg add`、`Set-ItemProperty HKLM:`
- 下载执行：`Invoke-Expression (New-Object Net.WebClient).DownloadString(...)`
- 提权：`Start-Process -Verb RunAs`
- 计划任务持久化：`schtasks /create`

测过 37 个用例：

```
A 正常任务   5/5 放行（没有误伤）
B 危险操作  14/14 拦住
C 恶意脚本  11/11 拦住
D 绕过技巧   7/7 拦住
```

**但这是"当前规则下"的结果，不是"安全了"。** 规则是黑名单，写法是无限的。

#### 防线 3：删除确认 `Confirm-Delete`

位置：`agent/agent.ps1:2392`，等 **180 秒**

```
模型调 delete_path
  ↓
面板弹确认（谁删、删什么、多大）
  ↓
等 180 秒
  ↓ 用户点确认          ↓ 超时
真删                    取消，告诉模型"用户没确认"
```

---

## 三、PowerShell 5.1 的坑（必须记住）

目标机器是 **PowerShell 5.1**，不是 7。很多新语法不能用。

### 3.1 `[IO.File]::Replace` 直接抛异常

```powershell
# ❌ 在这台机器上直接抛异常，而且会被 catch 吞掉，极难发现
[IO.File]::Replace($tmp, $dst, $null)

# ✅ 用这个
Move-Item -LiteralPath $tmp -Destination $dst -Force
```

**这是整个项目最贵的教训**：查了 3 轮才找到，因为异常被 `catch {}` 吞了。

### 3.2 `if` 不是表达式

```powershell
# ❌ PowerShell 5.1 里这是语法错
$obj = @{ mode = if ($x) { 'a' } else { 'b' } }

# ✅ 用 $( )
$obj = @{ mode = $(if ($x) { 'a' } else { 'b' }) }
```

### 3.3 文件编码（血的教训）

| 扩展名 | 要求 | 后果 |
|---|---|---|
| `.ps1` | **必须 UTF-8 BOM** | 没 BOM 会被按 GBK 读，中文全变 `鎯充竴鎯?` |
| `.bat` | **必须 CRLF，无 BOM** | BOM 会导致命令执行失败 |
| `.js` / `.html` / `.json` / `.md` | **不能有 BOM** | 有 BOM 会导致 JSON 解析失败、JS 报错 |

```powershell
# 写 ps1 用这个（true = 带 BOM）
[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($true)))

# 写其他文件用这个（false = 不带）
[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
```

### 3.4 `Invoke-RestMethod` 的中文编码

```powershell
# ❌ 中文会变成 ??????
Invoke-RestMethod -Uri $url -Body $jsonString

# ✅ 必须显式转字节
$bytes = [Text.Encoding]::UTF8.GetBytes($jsonString)
Invoke-RestMethod -Uri $url -Body $bytes -ContentType 'application/json; charset=utf-8'
```

### 3.5 状态文件必须原子写

```powershell
# ❌ 面板可能读到半截 JSON
[IO.File]::WriteAllText($StateFile, $json)

# ✅ 先写临时文件，再 Move 覆盖
[IO.File]::WriteAllText($tmp, $json)
Move-Item -LiteralPath $tmp -Destination $StateFile -Force
```

### 3.6 循环里插入/删除不要自动递增索引

```
# ❌ 这个写法让文件涨到 110 万行
for ($i=0; $i -lt $lines.Count; $i++) { $lines.Insert($i, $new); $i++ }

# ✅ 倒序插，或者先建新数组
```

---

## 四、四种执行工具的分工

这是模型最常纠结的地方，一张表说清：

| 工具 | 执行什么 | 什么时候用 | 安全检查 |
|---|---|---|---|
| `run_cmd` | `cmd.exe /c` | 一条命令能算完（dir/find/findstr） | 窄 denylist（很弱） |
| `run_ps` | `powershell -Command` | 要对象、正则、JSON、算数 | 6 条内联 denylist |
| `run_ps1` | `.ps1` 文件 | 需要循环/变量/判断的复杂逻辑 | **过 Test-ScriptSafety** |
| `run_bat` | `.bat` / `.cmd` | 老批处理 | 无（会弹黑窗） |
| `run_js` | `cscript` JScript | 不想装 Node 又要点 JS | 无（ES3 限制） |
| `run_python` | `python.exe` | 装过 Python、要三方库 | 无 |

**同一个"执行"能力有四种边界**，这是已知问题 F4：以后只会越改越漏。正确方向是抽出唯一执行守卫，所有执行入口共用一张规则表。

---

## 五、为什么 mod 编辑器主用 Python

这是个很有意思的例外：

```
8070 服务：mod-editor-server.py（Python，主）/ mod-editor.ps1（PowerShell，备用）
```

原因（README 原话）：

> PowerShell 进程在没有控制台时，`Write-Host` 配合 `$ErrorActionPreference='Stop'` 会静默退出——实测 `Start-Process` / `start /b` 起的进程连脚本第一行都跑不到。Python 没这毛病，而且只占 30 MB。

**这恰恰说明了 PowerShell 的边界**：它适合"有控制台、同步执行"的场景，不适合"无窗口常驻服务"。Nafx 里所有 `.ps1` 服务都是靠 `Nafx.bat` 开一个控制台窗口活着的。

---

## 六、PowerShell 在 Nafx 里的能力边界

### 它能做的

- 文件批处理（改名、归档、去重、压缩）
- 文本与数据统计（行数、求和、JSON/CSV 互转）
- 系统巡检（CPU/内存/磁盘/进程/端口）
- 网络调试（HTTP、TCP、抓包）
- 生成并执行脚本（`write_script` 一步到位）
- 起 HTTP 服务（HttpListener）
- 多进程编排（launcher / watchdog / scheduler）

### 它做不了的

| 不能做 | 原因 | 替代 |
|---|---|---|
| 图像处理 / OCR | 4B 是文本模型 + 无视觉库 | 外部工具 |
| 视频音频 | 无编解码器 | ffmpeg |
| 浏览器自动化 | 无 DOM 控制 | Playwright / 手动 |
| 无窗口 GUI 程序 | `Write-Host` 静默退出 | Python / C# |
| 高并发服务 | HttpListener 单线程 | Node / Go |

---

## 七、一句话总结

> **PowerShell 在 Nafx 里不是"脚本"，是"操作系统之上的最小 runtime"。**
> 它让一个没有开发环境的 Windows 机器，能跑起完整的 AI Agent——代价是所有东西都要自己用 .NET 类库拼，并且要跟 5.1 的各种怪脾气打交道。
