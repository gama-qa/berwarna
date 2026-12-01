# Builds an installable Berwarna APK on Windows.
# Usage (from the mobile folder):  powershell -ExecutionPolicy Bypass -File .\build-apk.ps1
#
# Why a staging copy: this project lives in a long folder path, and the C++ build of
# react-native-screens / react-native-worklets then exceeds Windows' 260-character path limit
# ("ninja: error: mkdir(...): No such file or directory"). A drive-letter mapping (subst) does not
# help because Node resolves it back to the long path. So the app is mirrored into a short folder,
# built there, and the APK is copied back. Your project folder is never modified by the mirror.

param(
    # Short folder used only for building. Safe to delete at any time.
    [string]$StageDir = "$env:USERPROFILE\bwb"
)

$ErrorActionPreference = 'Stop'
$mobileDir = $PSScriptRoot
$projectDir = Split-Path $mobileDir -Parent
$stageMobile = Join-Path $StageDir 'mobile'

if ($stageMobile.StartsWith($mobileDir, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "StageDir must be outside the project folder."
}

Write-Host "1/4 Mirroring app source to $stageMobile ..."
# /MIR only deletes files inside the staging folder. Build outputs there are kept for speed.
robocopy $mobileDir $stageMobile /MIR /NFL /NDL /NJH /NJS /NP `
    /XD "$mobileDir\android" "$mobileDir\.expo" "$mobileDir\node_modules\.cache" `
    /XF 'build-apk.ps1' | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed with code $LASTEXITCODE" }

Push-Location $stageMobile
try {
    Write-Host '2/4 Generating native Android project from app.json ...'
    $env:CI = '1'
    npx expo prebuild --platform android --no-install
    if ($LASTEXITCODE -ne 0) { throw 'expo prebuild failed' }

    Write-Host '3/4 Building release APK (first build: 10-30 minutes) ...'
    Set-Location (Join-Path $stageMobile 'android')
    .\gradlew.bat assembleRelease
    if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed' }
    .\gradlew.bat --stop | Out-Null
}
finally {
    Pop-Location
}

$apk = Join-Path $stageMobile 'android\app\build\outputs\apk\release\app-release.apk'
$output = Join-Path $projectDir 'Berwarna.apk'
Copy-Item $apk $output -Force
Write-Host ''
Write-Host "4/4 APK ready: $output"
Write-Host 'Copy it to your phone and open it (allow "install unknown apps"),'
Write-Host 'or with USB debugging on:  adb install -r Berwarna.apk'
