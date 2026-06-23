$ProjectRoot = $PSScriptRoot
if (-not $ProjectRoot) {
    $ProjectRoot = Get-Location
}

$OLLAMA_MODEL = if ($env:OLLAMA_MODEL) { $env:OLLAMA_MODEL } else { "llama3.1:8b" }
$OLLAMA_URL = if ($env:OLLAMA_URL) { $env:OLLAMA_URL } else { "http://localhost:11434" }

function Resolve-OllamaExe {
    $cmd = Get-Command ollama -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"),
        (Join-Path $env:ProgramFiles "Ollama\ollama.exe")
    )
    foreach ($path in $candidates) {
        if (Test-Path $path) { return $path }
    }
    return $null
}

function Invoke-Ollama {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$OllamaArgs)
    if (-not $script:OllamaExe) { return $null }
    & $script:OllamaExe @OllamaArgs
}

$script:OllamaExe = Resolve-OllamaExe

function Test-OllamaRunning {
    try {
        $response = Invoke-WebRequest -Uri "$OLLAMA_URL/api/tags" -TimeoutSec 3 -UseBasicParsing
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   ACA - Automated Code Assessment" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "Checking Node.js..." -ForegroundColor Yellow
try {
    $nodeVersion = node --version
    Write-Host "Node.js found: $nodeVersion" -ForegroundColor Green
} catch {
    Write-Host "ERROR: Node.js not found. Please install Node.js first." -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Checking Python..." -ForegroundColor Yellow
try {
    $pythonVersion = python --version
    Write-Host "Python found: $pythonVersion" -ForegroundColor Green
} catch {
    Write-Host "ERROR: Python not found. Please install Python first." -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Checking Ollama (AI reflection)..." -ForegroundColor Yellow
$ollamaReady = $false

if (-not $script:OllamaExe) {
    Write-Host "WARNING: Ollama not found. Adaptive reflection will use fallback questions." -ForegroundColor Yellow
    Write-Host "Install from https://ollama.com" -ForegroundColor Yellow
} else {
    try {
        $ollamaVersion = Invoke-Ollama --version 2>&1 | Select-Object -First 1
        Write-Host "Ollama found: $ollamaVersion" -ForegroundColor Green
        Write-Host "  ($($script:OllamaExe))" -ForegroundColor DarkGray
    } catch {
        Write-Host "Ollama found at $($script:OllamaExe)" -ForegroundColor Green
    }

    if (Test-OllamaRunning) {
        Write-Host "Ollama is already running." -ForegroundColor Green
        $ollamaReady = $true
    } else {
        Write-Host "Starting Ollama..." -ForegroundColor Cyan
        $ollamaServeCmd = "Write-Host 'Ollama server' -ForegroundColor Cyan; & '$($script:OllamaExe)' serve"
        Start-Process powershell -ArgumentList "-NoExit", "-Command", $ollamaServeCmd

        for ($i = 1; $i -le 15; $i++) {
            Start-Sleep -Seconds 2
            if (Test-OllamaRunning) {
                Write-Host "Ollama is running." -ForegroundColor Green
                $ollamaReady = $true
                break
            }
        }

        if (-not $ollamaReady) {
            Write-Host "WARNING: Ollama did not respond in time. Reflection will use fallback questions." -ForegroundColor Yellow
        }
    }

    if ($ollamaReady) {
        $modelBase = ($OLLAMA_MODEL -split ':')[0]
        $modelList = (Invoke-Ollama list 2>&1) | Out-String
        if ($modelList -notmatch [regex]::Escape($modelBase)) {
            Write-Host "Pulling Ollama model '$OLLAMA_MODEL' (first run may take several minutes)..." -ForegroundColor Cyan
            Invoke-Ollama pull $OLLAMA_MODEL
            if ($LASTEXITCODE -ne 0) {
                Write-Host "WARNING: Failed to pull model. Reflection will use fallback questions." -ForegroundColor Yellow
            } else {
                Write-Host "Model ready: $OLLAMA_MODEL" -ForegroundColor Green
            }
        } else {
            Write-Host "Ollama model ready: $OLLAMA_MODEL" -ForegroundColor Green
        }
    }
}

Write-Host ""
Write-Host "Installing dependencies..." -ForegroundColor Yellow

Write-Host "Installing backend dependencies..." -ForegroundColor Cyan
Set-Location (Join-Path $ProjectRoot "backend")
npm install
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Failed to install backend dependencies" -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Installing frontend dependencies..." -ForegroundColor Cyan
Set-Location (Join-Path $ProjectRoot "frontend")
npm install
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Failed to install frontend dependencies" -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Setting up Python virtual environment..." -ForegroundColor Cyan
Set-Location (Join-Path $ProjectRoot "runner")
if (!(Test-Path ".venv")) {
    python -m venv .venv
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ERROR: Failed to create virtual environment" -ForegroundColor Red
        Read-Host "Press Enter to exit"
        exit 1
    }
}

$venvPython = Join-Path (Get-Location) ".venv\Scripts\python.exe"
Write-Host "Installing Python dependencies inside virtual environment..." -ForegroundColor Cyan
& $venvPython -m pip install --upgrade pip | Out-Null
& $venvPython -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Failed to install Python dependencies" -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Set-Location $ProjectRoot

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "   All dependencies installed!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Starting services..." -ForegroundColor Yellow
Write-Host ""

$backendPath = Join-Path $ProjectRoot "backend"
$runnerPath = Join-Path $ProjectRoot "runner"
$frontendPath = Join-Path $ProjectRoot "frontend"
$runnerPython = Join-Path $runnerPath ".venv\Scripts\python.exe"

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$backendPath'; Write-Host 'ACA Backend' -ForegroundColor Cyan; node src/index.js"
Start-Sleep -Seconds 3

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$runnerPath'; Write-Host 'ACA Runner' -ForegroundColor Cyan; & '$runnerPython' runner.py"
Start-Sleep -Seconds 3

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$frontendPath'; Write-Host 'ACA Frontend' -ForegroundColor Cyan; npm run dev"

Write-Host "========================================" -ForegroundColor Green
Write-Host "   All services started!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Frontend:     http://localhost:5173" -ForegroundColor Yellow
Write-Host "Backend API:  http://localhost:3000/api" -ForegroundColor Yellow
Write-Host "Runner API:   http://localhost:5001/health" -ForegroundColor Yellow
Write-Host "Ollama API:   $OLLAMA_URL" -ForegroundColor Yellow
if ($ollamaReady) {
    Write-Host "AI model:     $OLLAMA_MODEL" -ForegroundColor Yellow
} else {
    Write-Host "AI model:     (fallback mode - install/start Ollama for adaptive questions)" -ForegroundColor DarkYellow
}
Write-Host ""
Write-Host "Terminal windows opened: Ollama (if started), Backend, Runner, Frontend." -ForegroundColor Cyan
Write-Host "Press any key to close this launcher..." -ForegroundColor Cyan
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
