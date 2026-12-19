# TrivediAI helper on the owner's Windows PC "trivedi-ai" (RTX 5080), Dec 18 2026.
# The PC helps the Mac: it answers with its own chat model (gpt-oss 20B, in Ollama) and makes new pictures (Z-Image Turbo).
# Run once: right-click Start > "Terminal (Admin)" or "Windows PowerShell (Admin)", paste this line, press Enter:
#   irm https://raw.githubusercontent.com/atrivedi85/storepos-updates/main/home/agent/setup-pc.ps1 | iex
# It asks before every download and shows its size. Safe to run again (keeps the key and settings).
# Everything goes into C:\TrivediHome. The key the PC uses to connect is made here and saved only in C:\TrivediHome\config.json;
# the website gets only its fingerprint, and you press Connect on trivedipos.com/studio. Nothing secret is shown or typed.
$ErrorActionPreference = 'Stop'
$Branch = if ($env:TRIVEDI_BRANCH) { $env:TRIVEDI_BRANCH } else { 'main' }
$Raw = "https://raw.githubusercontent.com/atrivedi85/storepos-updates/$Branch/home/agent"
$D = 'C:\TrivediHome'; $Models = "$D\Models"; $Log = "$D\setup-log.txt"
New-Item -ItemType Directory -Force -Path $D, $Models, "$D\data" | Out-Null
function Say($t) { Write-Host $t -ForegroundColor Cyan; Add-Content -Path $Log -Value ("$(Get-Date -Format 'HH:mm:ss') $t") }
function Ask($t) { $r = Read-Host "$t  (Y = yes, N = skip)"; return $r -match '^[yY]' }

Say "TrivediAI PC helper set-up. Log: $Log"
# 1. Python 3.12 and Ollama (from Microsoft's winget, their official installers)
# A real Python 3.12 is needed (the "py" launcher alone, or the Microsoft Store "python" shortcut, is not enough).
function Py312 {
  foreach ($c in @("$env:LOCALAPPDATA\Programs\Python\Python312\python.exe", "$env:ProgramFiles\Python312\python.exe")) { if (Test-Path $c) { return $c } }
  try { $p = (& py -3.12 -c "import sys; print(sys.executable)" 2>$null); if ($LASTEXITCODE -eq 0 -and $p -and (Test-Path $p)) { return $p } } catch {}
  return $null
}
if (-not (Py312)) {
  if (Ask 'Install Python 3.12 (about 30 MB, python.org installer through winget)?') { winget install -e --id Python.Python.3.12 --scope machine --accept-package-agreements --accept-source-agreements; $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
}
$Base = Py312
if (-not $Base) { Say 'Python 3.12 is not installed, so the set-up cannot go on. Run it again and answer Y to Python.'; return }
if (-not (Get-Command ollama -ErrorAction SilentlyContinue) -and -not (Test-Path "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe")) {
  if (Ask 'Install Ollama for Windows (about 1 GB, ollama.com installer through winget)?') { winget install -e --id Ollama.Ollama --accept-package-agreements --accept-source-agreements }
}
$Ollama = (Get-Command ollama -ErrorAction SilentlyContinue).Source; if (-not $Ollama) { $Ollama = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" }

# 2. the helper's own files, from the owner's GitHub (public repo, no secrets in it)
Say 'Getting the helper files from GitHub'
foreach ($f in 'trivedi_home.py', 'code_agent.py', 'pc_draw.py') { Invoke-WebRequest -UseBasicParsing "$Raw/$f" -OutFile "$D\$f" }

# 3. a private Python for the helper, with the picture tools (PyTorch for RTX 50 cards: CUDA 12.8)
if (-not (Test-Path "$D\venv\Scripts\python.exe")) { & $Base -m venv "$D\venv" }
if (-not (Test-Path "$D\venv\Scripts\python.exe")) { Say 'Could not make the private Python in C:\TrivediHome\venv - send Claude a photo of this window.'; return }
$Py = "$D\venv\Scripts\python.exe"; $Pyw = "$D\venv\Scripts\pythonw.exe"
if (Ask 'Install the picture tools: PyTorch for the RTX 5080 (about 3 GB) and diffusers (small), from pytorch.org and PyPI?') {
  & $Py -m pip install --upgrade pip | Out-Null
  & $Py -m pip install torch --index-url https://download.pytorch.org/whl/cu128
  & $Py -m pip install -U diffusers transformers accelerate safetensors huggingface_hub pillow
}

# 4. the picture model and the chat model
if (-not (Test-Path "$Models\z-image-turbo.ready")) {
  if (Ask 'Download the picture model Z-Image Turbo (about 20 GB, from Hugging Face, Tongyi-MAI/Z-Image-Turbo - the same model the Mac uses)?') {
    & $Py -c "import os; os.environ['HF_HOME']=r'$Models'; from huggingface_hub import snapshot_download; snapshot_download('Tongyi-MAI/Z-Image-Turbo', cache_dir=os.path.join(r'$Models','hub'))"
    if ($LASTEXITCODE -eq 0) { Set-Content -Path "$Models\z-image-turbo.ready" -Value 'Tongyi-MAI/Z-Image-Turbo' }
  }
}
function OllamaUp { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://127.0.0.1:11434/api/tags | Out-Null; return $true } catch { return $false } }
if (-not (OllamaUp) -and (Test-Path $Ollama)) { Start-Process -WindowStyle Hidden -FilePath $Ollama -ArgumentList 'serve'; Start-Sleep 6 }
if (Ask 'Download the chat model gpt-oss 20B (about 13 GB, from ollama.com)?') { & $Ollama pull gpt-oss:20b }

# 5. settings and the key (made here; only its fingerprint goes to the website)
$Cfg = "$D\config.json"
$c = if (Test-Path $Cfg) { Get-Content $Cfg -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
function Put($o, $k, $v) { if ($o.PSObject.Properties[$k]) { $o.$k = $v } else { $o | Add-Member -NotePropertyName $k -NotePropertyValue $v } }
Put $c 'server' 'https://trivedipos.com'; Put $c 'dataDir' "$D\data"; Put $c 'engine' ([pscustomobject]@{ type = 'none' })
Put $c 'ollama' 'http://127.0.0.1:11434'; Put $c 'aiMax' 2
Put $c 'media' ([pscustomobject]@{ cli = $Py; cliPrefix = "$D\pc_draw.py"; modelsDir = $Models; imageModel = 'z-image-turbo.ready'; videoModel = 'videos-are-made-on-the-mac'; editModel = 'none'; freeChat = $true })
$new = $false
if (-not ($c.PSObject.Properties['key'] -and $c.key -match '^[a-f0-9]{64}$')) { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); Put $c 'key' (($b | ForEach-Object { $_.ToString('x2') }) -join ''); $new = $true }
[IO.File]::WriteAllText($Cfg, ($c | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding $false))
icacls $Cfg /inheritance:r /grant:r "$($env:USERNAME):(F)" | Out-Null
$Hash = (Get-FileHash -Algorithm SHA256 -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($c.key)))).Hash.ToLower()

# 6. start by itself when the owner signs in, and never sleep (it must be awake to help)
$act = New-ScheduledTaskAction -Execute $Pyw -Argument "`"$D\trivedi_home.py`"" -WorkingDirectory $D
$trg = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'TrivediAI PC helper' -Action $act -Trigger $trg -Settings $set -Force | Out-Null
powercfg /change standby-timeout-ac 0; powercfg /change hibernate-timeout-ac 0
Stop-ScheduledTask -TaskName 'TrivediAI PC helper' -ErrorAction SilentlyContinue; Start-ScheduledTask -TaskName 'TrivediAI PC helper'
Say 'Helper started (and starts by itself when you sign in). Sleep is turned off while plugged in.'

# 7. a quick test picture, then connect on the website
if (Test-Path "$Models\z-image-turbo.ready") {
  Say 'Test picture (the first one takes a minute while the model loads)...'
  $ErrorActionPreference = 'Continue'   # a harmless warning from the picture tools must not stop the set-up
  & $Py "$D\pc_draw.py" generate --no-download-missing --models-dir $Models --prompt 'A small red cube on a wooden table, soft daylight, photo' --width 1024 --height 1024 --output "$D\test-picture.png" 2>&1 | Select-Object -Last 3 | ForEach-Object { Say $_ }
  if (Test-Path "$D\test-picture.png") { Say "Test picture made: $D\test-picture.png"; Start-Process "$D\test-picture.png" } else { Say 'The test picture was not made - send Claude a photo of this window. Connecting the PC still works for chat.' }
  $ErrorActionPreference = 'Stop'
}
if ($new -or (Ask 'Open the website to connect this PC again?')) { Start-Process "https://trivedipos.com/studio/#pair=$Hash&which=pc"; Say 'On the page that opens, press Connect (sign in first if asked).' }
Say 'RESULT: finished. You can close this window.'
