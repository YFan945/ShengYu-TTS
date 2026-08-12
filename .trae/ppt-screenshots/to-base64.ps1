$dir = "e:\ShengYu-TTS\.trae\ppt-screenshots"
$files = @("01-synthesis.png","02-design.png","03-clone.png","04-library.png","05-history.png","06-workspace.png")
foreach ($f in $files) {
    $path = Join-Path $dir $f
    $bytes = [System.IO.File]::ReadAllBytes($path)
    $b64 = [Convert]::ToBase64String($bytes)
    $name = $f -replace '\.png$',''
    Write-Output "${name}=${b64}"
}
