# ==============================================================================
# Artiva Automated Packaging Script for cPanel Deployment
# ==============================================================================
$ErrorActionPreference = "Stop"

$rootDir = Split-Path -Parent $PSScriptRoot
$cpanelDir = Join-Path $rootDir "deploy_cpanel"
$backendSrc = Join-Path $rootDir "backend"
$backendStaging = Join-Path $cpanelDir "backend"
$frontendDist = Join-Path $rootDir "dist"

Write-Host ">>> Preparing cPanel deployment packages in $cpanelDir..." -ForegroundColor Cyan

# 1. Clean and prepare staging directory
if (Test-Path $backendStaging) {
    Remove-Item -Recurse -Force $backendStaging
}
New-Item -ItemType Directory -Force -Path $backendStaging | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $backendStaging "src") | Out-Null

# 2. Copy backend files (excluding node_modules)
Write-Host ">>> Staging backend application files..." -ForegroundColor Cyan
Copy-Item (Join-Path $backendSrc "app.js") -Destination $backendStaging -Force
Copy-Item (Join-Path $backendSrc "server.js") -Destination $backendStaging -Force
Copy-Item (Join-Path $backendSrc "package.json") -Destination $backendStaging -Force
Copy-Item (Join-Path $backendSrc ".htaccess") -Destination $backendStaging -Force
Copy-Item (Join-Path $backendSrc ".env.example") -Destination $backendStaging -Force
Copy-Item -Path (Join-Path $backendSrc "src\*") -Destination (Join-Path $backendStaging "src") -Recurse -Force

# 3. Compress backend into zip archive
$backendZip = Join-Path $cpanelDir "artiva-backend-cpanel.zip"
if (Test-Path $backendZip) { Remove-Item -Force $backendZip }
Write-Host ">>> Creating $backendZip..." -ForegroundColor Cyan
Compress-Archive -Path "$backendStaging\*" -DestinationPath $backendZip -Force

# 4. Build frontend if needed or verify dist exists
Write-Host ">>> Building frontend React application..." -ForegroundColor Cyan
npm run build

# 5. Compress frontend into zip archive
$frontendZip = Join-Path $cpanelDir "artiva-frontend-cpanel.zip"
if (Test-Path $frontendZip) { Remove-Item -Force $frontendZip }
Write-Host ">>> Creating $frontendZip..." -ForegroundColor Cyan
Compress-Archive -Path "$frontendDist\*" -DestinationPath $frontendZip -Force

Write-Host "`n==============================================================================" -ForegroundColor Green
Write-Host "cPanel Packages Generated Successfully:" -ForegroundColor Green
Write-Host "1. Backend: $backendZip" -ForegroundColor Yellow
Write-Host "2. Frontend: $frontendZip" -ForegroundColor Yellow
Write-Host "==============================================================================" -ForegroundColor Green
