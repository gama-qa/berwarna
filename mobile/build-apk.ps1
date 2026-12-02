# Builds an installable Berwarna APK on Windows.
# Usage (from the mobile folder):  powershell -ExecutionPolicy Bypass -File .\build-apk.ps1
#   Phones (default):        -Archs arm64-v8a   -> ..\Berwarna.apk
#   Android emulator (PC):   -Archs x86_64      -> ..\Berwarna-x86_64.apk
#
# The APK contains the app, the JS bundle and the llama.cpp runtime. It does NOT contain the AI
# model files (~1.55 GB); the app downloads those itself after the user agrees.
#
# Why a staging copy: this project lives in a long folder path, and the C++ build of
# react-native-screens / react-native-worklets then exceeds Windows' 260-character path limit
# ("ninja: error: mkdir(...): No such file or directory"). A drive-letter mapping (subst) does not
# help because Node resolves it back to the long path. So the app is mirrored into a short folder,
# built there, and the APK is copied back. Your project folder is never modified by the mirror.

param(
    # Short folder used only for building. Safe to delete at any time.
    [string]$StageDir = "$env:USERPROFILE\bwb",
    # CPU architecture(s), comma separated: arm64-v8a for phones, x86_64 for the PC emulator.
    [string]$Archs = 'arm64-v8a',
    # 0 = Gradle default. A small number (2-3) limits parallel C++ compilation when the PC runs out of memory
    # ("Gradle build daemon disappeared unexpectedly" / hs_err log in android\).
    [int]$MaxWorkers = 0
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
    # --clean regenerates android/ so settings removed from app.json cannot linger.
    npx expo prebuild --platform android --no-install --clean
    if ($LASTEXITCODE -ne 0) { throw 'expo prebuild failed' }

    Write-Host '3/4 Building release APK (first build: 10-30 minutes) ...'
    Set-Location (Join-Path $stageMobile 'android')
    # Overrides the buildArchs value from app.json for this build only.
    # The init script moves CMake build folders to a short path (see gradle-short-cxx.init.gradle).
    $cxxRoot = Join-Path $env:SystemDrive 'cx'
    if ($MaxWorkers -gt 0) {
        .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Archs" -I (Join-Path $mobileDir 'gradle-short-cxx.init.gradle') "-PberwarnaCxxRoot=$cxxRoot" "-Dorg.gradle.workers.max=$MaxWorkers"
    }
    else {
        .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Archs" -I (Join-Path $mobileDir 'gradle-short-cxx.init.gradle') "-PberwarnaCxxRoot=$cxxRoot"
    }
    if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed' }
    .\gradlew.bat --stop | Out-Null
}
finally {
    Pop-Location
}

$apk = Join-Path $stageMobile 'android\app\build\outputs\apk\release\app-release.apk'
$name = if ($Archs -eq 'arm64-v8a') { 'Berwarna.apk' } else { "Berwarna-$($Archs -replace ',', '_').apk" }
$output = Join-Path $projectDir $name
Copy-Item $apk $output -Force
$sizeMb = [math]::Round((Get-Item $output).Length / 1MB, 1)
Write-Host ''
Write-Host "4/4 APK ready: $output ($sizeMb MB, $Archs)"
Write-Host 'Copy it to your phone and open it (allow "install unknown apps"),'
Write-Host 'or with USB debugging on:  adb install -r Berwarna.apk'
