param(
    [ValidateSet('patch', 'minor', 'major')]
    [string]$Bump = 'patch',
    [string]$Version = '',
    [string]$Notes = '',
    [string]$NotesFile = '',
    [switch]$SkipAndroid,
    [switch]$SkipDesktop,
    [switch]$SkipPublish
)

$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $root

function Read-Utf8([string]$path) {
    return [System.IO.File]::ReadAllText($path, [System.Text.UTF8Encoding]::new($false))
}

function Write-Utf8([string]$path, [string]$content, [bool]$withBom = $false) {
    [System.IO.File]::WriteAllText($path, $content, [System.Text.UTF8Encoding]::new($withBom))
}

function Step([string]$title) {
    Write-Host "`n==> $title" -ForegroundColor Cyan
}

function Invoke-Native([string]$failMessage, [scriptblock]$command) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $command
        if ($LASTEXITCODE -ne 0) { throw "$failMessage (exit code $LASTEXITCODE)" }
    } finally {
        $ErrorActionPreference = $prev
    }
}

# 1. Compute target version
$pkgPath = Join-Path $root 'package.json'
$pkgJson = Get-Content -LiteralPath $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
$currentVersion = [string]$pkgJson.version

if (-not $Version) {
    if ($currentVersion -notmatch '^(\d+)\.(\d+)\.(\d+)$') {
        throw "当前版本号格式无效：$currentVersion"
    }
    $major = [int]$Matches[1]
    $minor = [int]$Matches[2]
    $patch = [int]$Matches[3]
    switch ($Bump) {
        'major' { $major++; $minor = 0; $patch = 0 }
        'minor' { $minor++; $patch = 0 }
        'patch' { $patch++ }
    }
    $Version = "$major.$minor.$patch"
} else {
    if ($Version -notmatch '^(\d+)\.(\d+)\.(\d+)$') {
        throw "指定版本号格式无效（需为 X.Y.Z）：$Version"
    }
    $major = [int]$Matches[1]
    $minor = [int]$Matches[2]
    $patch = [int]$Matches[3]
}

$versionCode = $major * 10000 + $minor * 100 + $patch
$tag = "v$Version"
Step "版本升级：$currentVersion -> $Version (Android versionCode=$versionCode)"

# 2. Update version across all project files
$escapedCurrent = [regex]::Escape($currentVersion)

# package.json & desktop/package.json
foreach ($rel in @('package.json', 'desktop\package.json')) {
    $file = Join-Path $root $rel
    $text = Read-Utf8 $file
    $updated = [regex]::Replace($text, '("version"\s*:\s*")' + $escapedCurrent + '(")', "`${1}$Version`$2", 1)
    Write-Utf8 $file $updated
}

# package-lock.json & desktop/package-lock.json
foreach ($rel in @('package-lock.json', 'desktop\package-lock.json')) {
    $file = Join-Path $root $rel
    if (Test-Path -LiteralPath $file) {
        $text = Read-Utf8 $file
        $updated = $text -replace ('"version": "' + $escapedCurrent + '"'), ('"version": "' + $Version + '"')
        Write-Utf8 $file $updated
    }
}

# mobile/android/app/build.gradle
$gradleFile = Join-Path $root 'mobile\android\app\build.gradle'
$gradleText = Read-Utf8 $gradleFile
$gradleText = [regex]::Replace($gradleText, 'versionCode\s+\d+', "versionCode $versionCode")
$gradleText = [regex]::Replace($gradleText, 'versionName\s+"[^"]+"', "versionName `"$Version`"")
Write-Utf8 $gradleFile $gradleText

# mobile/android/build-apk.ps1 (Windows PowerShell 5.1 需要 UTF-8 BOM 以正确解析中文)
$apkScriptFile = Join-Path $root 'mobile\android\build-apk.ps1'
$apkScriptText = Read-Utf8 $apkScriptFile
$apkScriptText = [regex]::Replace($apkScriptText, 'ShengYu-Android-[0-9]+\.[0-9]+\.[0-9]+\.apk', "ShengYu-Android-$Version.apk")
Write-Utf8 $apkScriptFile $apkScriptText $true

# mobile/android/app/src/main/res/values/strings.xml
$stringsFile = Join-Path $root 'mobile\android\app\src\main\res\values\strings.xml'
$stringsText = Read-Utf8 $stringsFile
$stringsText = [regex]::Replace($stringsText, '(<string name="settings_version_default">)版本 [^<]+(</string>)', "`${1}版本 $Version`$2")
Write-Utf8 $stringsFile $stringsText

# README.md
$readmeFile = Join-Path $root 'README.md'
$readmeText = Read-Utf8 $readmeFile
$readmeText = [regex]::Replace($readmeText, 'dist-mobile/ShengYu-Android-[0-9]+\.[0-9]+\.[0-9]+\.apk', "dist-mobile/ShengYu-Android-$Version.apk")
Write-Utf8 $readmeFile $readmeText

# 3. Verify typecheck, lint, unit tests, Android parity
Step '执行代码校验（typecheck / lint / test / android parity）'
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw 'typecheck 失败' }
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'lint 失败' }
npm test
if ($LASTEXITCODE -ne 0) { throw '单元测试失败' }
if (-not $SkipAndroid) {
    npm run mobile:android:parity
    if ($LASTEXITCODE -ne 0) { throw 'Android 一致性契约检查失败' }
}

# 4. Build Desktop & Android artifacts
$assets = @()
if (-not $SkipDesktop) {
    Step "构建 Windows 桌面安装包 (v$Version)"
    npm run desktop:dist
    if ($LASTEXITCODE -ne 0) { throw 'Windows 桌面端打包失败' }
    $assets += @(
        (Join-Path $root "dist-desktop\ShengYu-Setup-$Version.exe"),
        (Join-Path $root "dist-desktop\ShengYu-Setup-$Version.exe.blockmap"),
        (Join-Path $root "dist-desktop\latest.yml")
    )
}

if (-not $SkipAndroid) {
    Step "构建 Android 安装包 (v$Version)"
    npm run mobile:android:build
    if ($LASTEXITCODE -ne 0) { throw 'Android APK 打包失败' }
    $assets += (Join-Path $root "dist-mobile\ShengYu-Android-$Version.apk")
}

foreach ($asset in $assets) {
    if (-not (Test-Path -LiteralPath $asset)) { throw "缺少构建产物：$asset" }
}

if ($SkipPublish) {
    Step "已完成本地升级与打包（已跳过提交与 GitHub 发布）：v$Version"
    $assets | ForEach-Object { Write-Host "  - $_" }
    exit 0
}

# 5. Commit, tag, and push to GitHub
Step "提交代码、打标签 $tag 并推送至 GitHub"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$lastTag = (git describe --tags --abbrev=0 2>$null)
$ErrorActionPreference = $prevPref
Invoke-Native 'git add 失败' { git add -u }
if (Test-Path -LiteralPath (Join-Path $root 'scripts\release.ps1')) {
    Invoke-Native 'git add scripts/release.ps1 失败' { git add scripts/release.ps1 }
}
Invoke-Native 'git commit 失败' { git commit -m "chore(release): v$Version" }
Invoke-Native "创建标签 $tag 失败" { git tag -a $tag -m "ShengYu Voice Studio $tag" }
Invoke-Native '推送代码与标签到 GitHub 失败' { git -c http.version=HTTP/1.1 push origin main --follow-tags }

# 6. Create GitHub Release with assets
Step "创建并发布 GitHub Release $tag"
$tempNotes = $null
if (-not $NotesFile) {
    $tempNotes = Join-Path ([System.IO.Path]::GetTempPath()) "shengyu-release-$Version.md"
    if ($Notes) {
        Write-Utf8 $tempNotes $Notes
    } else {
        $logRange = if ($lastTag) { "$lastTag..HEAD" } else { 'HEAD~5..HEAD' }
        $prevLogPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        $commits = (git log $logRange --pretty=format:"- %s" 2>$null) -join "`n"
        $ErrorActionPreference = $prevLogPref
        $autoNotes = @"
## 声屿 ShengYu Voice Studio $tag

### 更新内容
$commits

### 下载说明
- **Windows 安装包**：``ShengYu-Setup-$Version.exe``（附带 ``latest.yml`` 与 ``.blockmap``，支持桌面端应用内自动更新）
- **Android 独立版**：``ShengYu-Android-$Version.apk``
"@
        Write-Utf8 $tempNotes $autoNotes
    }
    $NotesFile = $tempNotes
}

try {
    Invoke-Native "GitHub Release $tag 创建失败" { & gh release create $tag @assets --title "ShengYu Voice Studio $tag" --notes-file $NotesFile }
} finally {
    if ($tempNotes -and (Test-Path -LiteralPath $tempNotes)) { Remove-Item -LiteralPath $tempNotes -Force }
}

Step "发布完成：$tag"
