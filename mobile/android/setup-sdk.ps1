param([switch]$AcceptLicenses)

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$sdkRoot = Join-Path $projectRoot '.android-sdk'
$downloadsRoot = Join-Path $projectRoot '.android-downloads'
$gradleRoot = Join-Path $projectRoot '.gradle-dist'
$toolsZip = Join-Path $downloadsRoot 'commandlinetools-win-15859902_latest.zip'
$toolsSha256 = '90AE805D20434428BFFCB699C290860F19BB5F66A67E6B330067E3DE801FB04A'
$gradleZip = Join-Path $downloadsRoot 'gradle-9.4.1-bin.zip'
$gradleSha = Join-Path $downloadsRoot 'gradle-9.4.1-bin.zip.sha256'

New-Item -ItemType Directory -Path $downloadsRoot,$sdkRoot,$gradleRoot -Force | Out-Null

if (-not (Test-Path -LiteralPath $toolsZip)) {
  Invoke-WebRequest 'https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip' -OutFile $toolsZip
}
if ((Get-FileHash -LiteralPath $toolsZip -Algorithm SHA256).Hash -ne $toolsSha256) {
  throw 'Android Command-line Tools SHA-256 校验失败。'
}

$androidCli = Join-Path $sdkRoot 'cmdline-tools\latest\bin\android.exe'
if (-not (Test-Path -LiteralPath $androidCli)) {
  $extractRoot = Join-Path $projectRoot '.android-sdk-extract'
  if (Test-Path -LiteralPath $extractRoot) { Remove-Item -LiteralPath $extractRoot -Recurse -Force }
  Expand-Archive -LiteralPath $toolsZip -DestinationPath $extractRoot -Force
  $latestRoot = Join-Path $sdkRoot 'cmdline-tools\latest'
  New-Item -ItemType Directory -Path (Split-Path $latestRoot) -Force | Out-Null
  if (Test-Path -LiteralPath $latestRoot) { Remove-Item -LiteralPath $latestRoot -Recurse -Force }
  Move-Item -LiteralPath (Join-Path $extractRoot 'cmdline-tools') -Destination $latestRoot
  Remove-Item -LiteralPath $extractRoot -Recurse -Force
}

$requiredSdkPaths = @(
  (Join-Path $sdkRoot 'platform-tools\adb.exe'),
  (Join-Path $sdkRoot 'platforms\android-36\android.jar'),
  (Join-Path $sdkRoot 'build-tools\36.0.0\aapt2.exe')
)
$missingSdkPaths = @($requiredSdkPaths | Where-Object { -not (Test-Path -LiteralPath $_) })
if ($missingSdkPaths.Count -gt 0) {
  if (-not $AcceptLicenses) {
    throw 'Android SDK 组件尚未安装。请加 -AcceptLicenses 以接受许可并完成安装。'
  }
  $env:ANDROID_USER_HOME = Join-Path $projectRoot '.android-user'
  New-Item -ItemType Directory -Path $env:ANDROID_USER_HOME -Force | Out-Null
  & $androidCli --no-metrics "--sdk=$sdkRoot" sdk install 'platform-tools' 'platforms;android-36' 'build-tools;36.0.0'
}
foreach ($requiredPath in $requiredSdkPaths) {
  if (-not (Test-Path -LiteralPath $requiredPath)) {
    throw "Android SDK 组件缺失：$requiredPath"
  }
}

if (-not (Test-Path -LiteralPath $gradleZip)) {
  Invoke-WebRequest 'https://services.gradle.org/distributions/gradle-9.4.1-bin.zip' -OutFile $gradleZip
  Invoke-WebRequest 'https://services.gradle.org/distributions/gradle-9.4.1-bin.zip.sha256' -OutFile $gradleSha
}
$expectedGradleHash = (Get-Content -LiteralPath $gradleSha -Raw).Trim().ToUpperInvariant()
if ((Get-FileHash -LiteralPath $gradleZip -Algorithm SHA256).Hash -ne $expectedGradleHash) {
  throw 'Gradle SHA-256 校验失败。'
}
if (-not (Test-Path -LiteralPath (Join-Path $gradleRoot 'gradle-9.4.1\bin\gradle.bat'))) {
  Expand-Archive -LiteralPath $gradleZip -DestinationPath $gradleRoot -Force
}

Write-Host "Android SDK 已安装到 $sdkRoot"
Write-Host "Gradle 已安装到 $gradleRoot"
