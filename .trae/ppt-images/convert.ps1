$files = Get-ChildItem -Filter '*.jpg'
foreach ($f in $files) {
    $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
    $b64 = [Convert]::ToBase64String($bytes)
    $name = $f.BaseName
    Write-Output "${name}=${b64}"
}
