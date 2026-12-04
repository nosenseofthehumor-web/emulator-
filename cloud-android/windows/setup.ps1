# DroidPocket for Windows — first-run setup + launcher.
# Runs from the folder the .exe extracted to (or from %LOCALAPPDATA%\DroidPocket).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1
#
# What it does:
#   1. Verifies hardware acceleration (WHPX). Tells you the exact fix if missing.
#   2. Downloads the Android 16 Play Store system image ONCE (Google's licence
#      forbids us shipping it inside the installer).
#   3. Creates the AVD by hand (no Java, no Android Studio, no sdkmanager).
#   4. Boots the emulator, starts the ADB bridge, opens the site pre-connected.
param(
  [switch]$NoBrowser,
  [int]$Port = 7860,
  [string]$Ram = "3072",
  [string]$Cores = "4"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Say($msg) { Write-Host $msg }
function Fail($msg) {
  Write-Host ""
  Write-Host "ERROR: $msg" -ForegroundColor Red
  Read-Host "Press Enter to close"
  exit 1
}

# ---------------------------------------------------------------- locations --
$Here = (Split-Path -Parent $MyInvocation.MyCommand.Path).TrimEnd('\')
$Home_ = (Join-Path $env:LOCALAPPDATA "DroidPocket").TrimEnd('\')
$Marker = Join-Path $Home_ ".installed"
$VersionFile = Join-Path $Here "version.txt"
$thisVersion = if (Test-Path $VersionFile) { (Get-Content $VersionFile -Raw).Trim() } else { "dev" }

# The .exe unzips to a temp folder that is deleted on exit, so relocate to a
# stable folder on first run (and on every upgrade), then re-launch from there.
if ($Here -ne $Home_) {
  $installedVersion = ""
  $installedMarker = Join-Path $Home_ ".installed"
  if (Test-Path $installedMarker) { $installedVersion = (Get-Content $installedMarker -Raw).Trim() }
  if (-not (Test-Path $installedMarker) -or $installedVersion -ne $thisVersion -or -not (Test-Path (Join-Path $Home_ "setup.ps1"))) {
    Say "Installing DroidPocket $thisVersion to $Home_ ..."
    New-Item -ItemType Directory -Force -Path $Home_ | Out-Null
    Copy-Item -Path (Join-Path $Here "*") -Destination $Home_ -Recurse -Force
    Set-Content -Path $installedMarker -Value $thisVersion -Encoding ASCII
  }
  $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", (Join-Path $Home_ "setup.ps1"),
               "-Port", "$Port", "-Ram", "$Ram", "-Cores", "$Cores")
  if ($NoBrowser) { $argList += "-NoBrowser" }
  Start-Process powershell -ArgumentList $argList -WorkingDirectory $Home_
  exit 0
}

$Root = $Here
$Sdk = Join-Path $Root "sdk"
$Emulator = Join-Path $Sdk "emulator\emulator.exe"
$Adb = Join-Path $Sdk "platform-tools\adb.exe"
$AvdHome = Join-Path $Root "avd"
$AvdName = "droidpocket"
$ImageRel = "system-images\android-36\google_apis_playstore\x86_64"
$ImageDir = Join-Path $Sdk $ImageRel
$TokenFile = Join-Path $Root "token.txt"

$env:ANDROID_SDK_ROOT = $Sdk
$env:ANDROID_HOME = $Sdk
$env:ANDROID_AVD_HOME = $AvdHome
$env:ANDROID_EMULATOR_HOME = Join-Path $Root "emulator-home"

# ------------------------------------------------------------ prerequisites --
if (-not (Test-Path $Emulator)) { Fail "emulator.exe is missing from the package (re-download the installer)." }

Say "Checking hardware acceleration (WHPX)..."
$accel = & $Emulator -accel-check 2>&1 | Out-String
if ($accel -match "WHPX.*installed and usable" -or $accel -match "is installed and usable") {
  Say "  OK - hardware acceleration available."
} else {
  Write-Host $accel
  Say ""
  Say "Hardware acceleration is OFF, so the emulator cannot run." -ForegroundColor Yellow
  Say "Enable it once (needs Administrator + one reboot):"
  Say ""
  Say "   1) Open PowerShell as Administrator and run:"
  Say ""
  Say "      Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All"
  Say ""
  Say "   2) Reboot.  (Windows Home works too; Pro/Enterprise also accept Hyper-V.)"
  Say ""
  Say "Also make sure virtualization is enabled in your BIOS/UEFI (Intel VT-x or AMD-V)."
  Say ""
  $open = Read-Host "Open the elevated prompt for you now? [y/N]"
  if ($open -match "^[yY]") {
    Start-Process powershell -Verb RunAs -ArgumentList @(
      "-NoExit", "-Command",
      "Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All"
    )
  }
  Fail "Re-run this launcher after the reboot."
}

# ------------------------------------------------------------- system image --
$imageIni = Join-Path $ImageDir "source.properties"
if (-not (Test-Path $imageIni)) {
  Say ""
  Say "Downloading the Android 16 + Google Play system image (one time, ~1.3 GB)..."
  Say "  (Google's SDK licence means it cannot be bundled inside the installer.)"
  New-Item -ItemType Directory -Force -Path $ImageDir | Out-Null

  $manifestUrl = "https://dl.google.com/android/repository/sys-img/google_apis_playstore/sys-img2-3.xml"
  $tmpZip = Join-Path $env:TEMP "droidpocket-sysimg.zip"
  $downloaded = $false

  try {
    [xml]$xml = (New-Object System.Net.WebClient).DownloadString($manifestUrl)
  } catch {
    Fail "Could not reach dl.google.com to list system images. Check your connection/VPN and retry."
  }

  $pkg = $xml.sdkRepository.remotePackage |
    Where-Object { $_.path -eq "system-images;android-36;google_apis_playstore;x86_64" } |
    Select-Object -First 1
  if (-not $pkg) {
    # Fall back to any android-36 playstore x86_64 image
    $pkg = $xml.sdkRepository.remotePackage |
      Where-Object { $_.path -like "system-images;android-36;*x86_64*" } |
      Select-Object -First 1
  }
  if (-not $pkg) { Fail "No Android 36 x86_64 Play Store image found in Google's repository." }

  $archive = $pkg.archives.archive | Where-Object { $_.hostOs -eq "windows" } | Select-Object -First 1
  if (-not $archive) { $archive = $pkg.archives.archive | Select-Object -First 1 }
  $url = "https://dl.google.com/android/repository/" + $archive.url
  Say "  $url"

  try {
    $client = New-Object System.Net.WebClient
    $client.DownloadFile($url, $tmpZip)
    $downloaded = $true
  } catch {
    Fail "Download failed: $($_.Exception.Message)"
  }

  if ($downloaded) {
    $tmpDir = Join-Path $env:TEMP "droidpocket-sysimg"
    if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
    Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
    $src = Join-Path $tmpDir "x86_64"
    if (-not (Test-Path $src)) { $src = Get-ChildItem $tmpDir -Directory | Select-Object -First 1 | ForEach-Object { $_.FullName } }
    Copy-Item -Path (Join-Path $src "*") -Destination $ImageDir -Recurse -Force
    Remove-Item -Recurse -Force $tmpDir, $tmpZip -ErrorAction SilentlyContinue
    Say "  System image installed."
  }
}

# --------------------------------------------------------------------- AVD ---
$avdDir = Join-Path $AvdHome "$AvdName.avd"
New-Item -ItemType Directory -Force -Path $avdDir | Out-Null
New-Item -ItemType Directory -Force -Path $AvdHome | Out-Null

@"
avd.ini.encoding=UTF-8
path=$avdDir
path.rel=avd\$AvdName.avd
target=android-36
"@ | Set-Content -Path (Join-Path $AvdHome "$AvdName.ini") -Encoding ASCII

$configPath = Join-Path $avdDir "config.ini"
if (-not (Test-Path $configPath)) {
@"
AvdId=$AvdName
avd.ini.displayname=DroidPocket Android 16
avd.ini.encoding=UTF-8
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=$Cores
image.sysdir.1=$($ImageRel.Replace('\','/'))/
tag.id=google_apis_playstore
tag.display=Google Play
PlayStore.enabled=true
hw.ramSize=$Ram
vm.heapSize=256
disk.dataPartition.size=6G
hw.lcd.width=1080
hw.lcd.height=2400
hw.lcd.density=420
hw.gpu.enabled=yes
hw.gpu.mode=host
hw.keyboard=yes
hw.mainKeys=no
hw.audioInput=no
hw.audioOutput=yes
fastboot.forceColdBoot=no
fastboot.forceFastBoot=yes
showDeviceFrame=no
skin.dynamic=yes
"@ | Set-Content -Path $configPath -Encoding ASCII
}

# ------------------------------------------------------------------- token ---
if (-not (Test-Path $TokenFile)) {
  $bytes = New-Object byte[] 16
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  ($bytes | ForEach-Object { $_.ToString("x2") }) -join "" | Set-Content -Path $TokenFile -Encoding ASCII
}
$Token = (Get-Content $TokenFile -Raw).Trim()

# --------------------------------------------------------------- emulator ----
Say ""
Say "Starting Android 16 + Google Play (first boot takes a few minutes)..."
$emuArgs = @(
  "-avd", $AvdName,
  "-no-window", "-no-audio", "-no-boot-anim", "-no-metrics",
  "-camera-back", "none", "-camera-front", "none",
  "-skip-adb-auth",
  "-gpu", "host",
  "-memory", $Ram,
  "-cores", $Cores
)
$emu = Start-Process -FilePath $Emulator -ArgumentList $emuArgs -PassThru -WindowStyle Hidden
Say "  emulator pid $($emu.Id)"

if (-not (Test-Path $Adb)) { Fail "adb.exe is missing from platform-tools." }
& $Adb start-server 2>&1 | Out-Null

$booted = $false
for ($i = 0; $i -lt 180; $i++) {
  Start-Sleep -Seconds 2
  if ($emu.HasExited) { Fail "The emulator exited. Run '$Emulator' manually to see the error." }
  $state = (& $Adb -s emulator-5554 shell getprop sys.boot_completed 2>$null | Out-String).Trim()
  if ($i % 5 -eq 0) { Write-Host "  booting... ($([int](($i*2)) )s)" }
  if ($state -eq "1") { $booted = $true; break }
}
if (-not $booted) { Fail "Android did not finish booting in 6 minutes." }

Say "  Android is up. Applying 720x1600 + max media volume..."
& $Adb -s emulator-5554 shell "wm size 720x1600; wm density 320" 2>&1 | Out-Null
& $Adb -s emulator-5554 shell "settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0" 2>&1 | Out-Null
& $Adb -s emulator-5554 shell "cmd media_session volume --stream 3 --set 15" 2>&1 | Out-Null

# ------------------------------------------------------------------ bridge ---
$Node = Join-Path $Root "node\node.exe"
if (-not (Test-Path $Node)) { Fail "node.exe is missing from the package." }
$Bridge = Join-Path $Root "bridge.mjs"
$env:BRIDGE_TOKEN = $Token
$env:PORT = "$Port"
$env:BIND_HOST = "127.0.0.1"
$env:ADB_TARGET_HOST = "127.0.0.1"
$env:ADB_TARGET_PORT = "5555"

$url = "ws://127.0.0.1:$Port/?token=$Token"
Say ""
Say "=================================================================="
Say " DroidPocket is ready  ->  $url"
Say "=================================================================="
Say " Leave this window open while you use it (Ctrl+C to stop)."
Say ""

if (-not $NoBrowser) {
  $deep = "https://emulator-mocha.vercel.app/?bridge=" + [uri]::EscapeDataString("ws://127.0.0.1:$Port/") + "&token=" + $Token
  Start-Process $deep
}

try {
  & $Node $Bridge
} finally {
  Say "Shutting down..."
  & $Adb -s emulator-5554 emu kill 2>&1 | Out-Null
  if (-not $emu.HasExited) { $emu.Kill() }
}
