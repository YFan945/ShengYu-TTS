$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$sdkRoot = Join-Path $projectRoot '.android-sdk'
$gradleHome = Join-Path $projectRoot '.gradle-mobile'
$gradle = Join-Path $projectRoot '.gradle-dist\gradle-9.4.1\bin\gradle.bat'
$outputDir = Join-Path $projectRoot 'dist-mobile'
$sourceApk = Join-Path $PSScriptRoot 'app\build\outputs\apk\debug\app-debug.apk'
$targetApk = Join-Path $outputDir 'ShengYu-Android-0.4.2.apk'

if (-not (Test-Path -LiteralPath $gradle)) { throw '缺少 Gradle，请先运行 npm.cmd run mobile:android:setup。' }
if (-not (Test-Path -LiteralPath (Join-Path $sdkRoot 'platforms\android-36\android.jar'))) { throw '缺少 Android SDK 36，请先运行 npm.cmd run mobile:android:setup。' }

& (Join-Path $PSScriptRoot 'parity-check.ps1')
if (-not $?) { throw 'Android 与桌面/Web 功能一致性契约检查失败。' }

$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$env:GRADLE_USER_HOME = $gradleHome
& $gradle --no-daemon --stacktrace -p $PSScriptRoot :app:assembleDebug
if ($LASTEXITCODE -ne 0) { throw 'Android APK 构建失败。' }

New-Item -ItemType Directory -Path $outputDir -Force | Out-Null
Copy-Item -LiteralPath $sourceApk -Destination $targetApk -Force
$artifact = Get-Item -LiteralPath $targetApk
$apkStream = [System.IO.File]::OpenRead($targetApk)
$sha256 = [System.Security.Cryptography.SHA256]::Create()
try {
    $apkHash = [System.BitConverter]::ToString($sha256.ComputeHash($apkStream)).Replace('-', '')
} finally {
    $apkStream.Dispose()
    $sha256.Dispose()
}
Write-Host "APK：$($artifact.FullName)"
Write-Host "大小：$([math]::Round($artifact.Length / 1MB, 2)) MB"
Write-Host "SHA256：$apkHash"
