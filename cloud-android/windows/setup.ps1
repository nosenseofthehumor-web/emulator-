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
  [string]$Ram = "",
  [string]$Cores = "",
  # "angle_indirect" (D3D11), "host" (desktop OpenGL), "swiftshader_indirect" (CPU).
  # Empty = try them in that order and keep the first backend that stays alive.
  [string]$Gpu = "",
  # Panel resolution Android renders at. "native" keeps 1080x2400.
  [string]$Panel = "720x1600"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Say($msg) { Write-Host $msg }

# --------------------------------------------------------------- vm sizing ---
# The screen is streamed by Android's *software* H.264 encoder, which runs on
# the guest vCPUs. Four cores cannot encode 720x1600 at 60 fps, so frames get
# dropped (which looks like stutter). Give the guest most of the host.
$HostThreads = [Environment]::ProcessorCount
if (-not $Cores) { $Cores = [string]([Math]::Min(8, [Math]::Max(4, $HostThreads - 2))) }
if (-not $Ram) { $Ram = "4096" }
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
               "-Port", "$Port", "-Ram", "$Ram", "-Cores", "$Cores",
               "-Gpu", "$Gpu", "-Panel", "$Panel")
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
# Primary path: the OFFICIAL resolver (sdkmanager, bundled with its own JRE).
# Hand-parsing Google's XML manifest was the v0.1.2 bug - it silently matched
# nothing. sdkmanager knows the correct package names, revisions and URLs.
$Jre = Join-Path $Root "jre"
$SdkManager = Join-Path $Sdk "cmdline-tools\latest\bin\sdkmanager.bat"
$ImageRel = "system-images\android-36\google_apis_playstore\x86_64"
$ImageDir = Join-Path $Sdk $ImageRel
$imageIni = Join-Path $ImageDir "source.properties"

function Install-ImageWithSdkManager {
  if (-not (Test-Path $SdkManager)) { Say "  (sdkmanager not bundled; using direct download)"; return $false }
  $javaExe = Join-Path $Jre "bin\java.exe"
  if (-not (Test-Path $javaExe)) { Say "  (bundled JRE missing; using direct download)"; return $false }

  $env:JAVA_HOME = $Jre
  $env:PATH = "$Jre\bin;$env:PATH"
  Say "  Using the official sdkmanager (bundled JRE) ..."
  $answers = ("y`n" * 60)
  # Try API 36 first, then step down so any still-supported image works.
  foreach ($pkg in @("system-images;android-36;google_apis_playstore;x86_64",
                     "system-images;android-35;google_apis_playstore;x86_64",
                     "system-images;android-34;google_apis_playstore;x86_64")) {
    Say "  sdkmanager --install $pkg"
    try {
      $answers | & $SdkManager --sdk_root="$Sdk" "$pkg" 2>&1 | Out-Host
    } catch {
      Say "  sdkmanager reported: $($_.Exception.Message)"
    }
    $apiTag = ($pkg -split ';')[1]
    $candidateRel = "system-images\$apiTag\google_apis_playstore\x86_64"
    if (Test-Path (Join-Path $Sdk "$candidateRel\source.properties")) {
      Say "  Installed $pkg"
      return $pkg
    }
  }
  return $false
}

function Install-ImageByDownload {
  # Fallback only: resolve the newest Play Store x86_64 image straight from
  # Google's manifest, namespace-agnostic (the v0.1.2 parser assumed a layout).
  $bases = @(
    "https://dl.google.com/android/repository/sys-img/google_apis_playstore/sys-img2-3.xml",
    "https://dl.google.com/android/repository/sys-img/google_apis_playstore/sys-img2-2.xml",
    "https://dl.google.com/android/repository/sys-img/google_apis_playstore/sys-img2-1.xml"
  )
  $found = @()
  foreach ($b in $bases) {
    try { [xml]$x = (New-Object System.Net.WebClient).DownloadString($b) } catch { continue }
    $nodes = $x.SelectNodes("//*[local-name()='remotePackage']")
    if (-not $nodes) { continue }
    foreach ($n in $nodes) {
      $pth = $n.GetAttribute("path")
      if (-not $pth) { continue }
      $found += $pth
      if ($pth -match '^system-images;android-(\d+);google_apis_playstore;x86_64$') {
        $arch = $n.SelectSingleNode(".//*[local-name()='archive'][*[local-name()='host-os']='windows']")
        if (-not $arch) { $arch = $n.SelectSingleNode(".//*[local-name()='archive']") }
        if (-not $arch) { continue }
        $u = $arch.SelectSingleNode(".//*[local-name()='complete']/*[local-name()='url']")
        if (-not $u) { continue }
        return @{ api = [int]$Matches[1]; url = "https://dl.google.com/android/repository/" + $u.InnerText.Trim(); path = $pth }
      }
    }
    break
  }
  if ($found.Count -gt 0) {
    Say "  Available Play Store packages: $(($found | Select-Object -First 6) -join ' , ')"
  } else {
    Say "  Could not read any package list from dl.google.com."
  }
  return $null
}

if (-not (Test-Path $imageIni)) {
  Say ""
  Say "Downloading the Android 16 + Google Play system image (one time, ~1.3 GB)..."
  Say "  (Google's SDK licence means it cannot be bundled inside the installer.)"

  $installedPkg = Install-ImageWithSdkManager
  if ($installedPkg) {
    $apiTag = ($installedPkg -split ';')[1]
    $ImageRel = "system-images\$apiTag\google_apis_playstore\x86_64"
    $ImageDir = Join-Path $Sdk $ImageRel
    $imageIni = Join-Path $ImageDir "source.properties"
  } else {
    $pick = Install-ImageByDownload
    if (-not $pick) {
      Fail "Could not obtain the Play Store system image automatically. Open an issue with this text, or install Android Studio once and copy 'system-images' into $Sdk"
    }
    $ImageRel = "system-images\android-$($pick.api)\google_apis_playstore\x86_64"
    $ImageDir = Join-Path $Sdk $ImageRel
    New-Item -ItemType Directory -Force -Path $ImageDir | Out-Null
    Say "  Downloading $($pick.url)"
    $tmpZip = Join-Path $env:TEMP "droidpocket-sysimg.zip"
    $client = New-Object System.Net.WebClient
    $total = 0
    Register-ObjectEvent -InputObject $client -EventName DownloadProgressChanged -Action {
      $pct = if ($EventArgs.TotalBytesToReceive -gt 0) { [int](100 * $EventArgs.BytesReceived / $EventArgs.TotalBytesToReceive) } else { 0 }
      if ($pct % 5 -eq 0) { Write-Host "    $pct%" }
    } | Out-Null
    $client.DownloadFile($pick.url, $tmpZip)
    $tmpDir = Join-Path $env:TEMP "droidpocket-sysimg"
    if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
    Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
    $src = Join-Path $tmpDir "x86_64"
    if (-not (Test-Path $src)) { $src = (Get-ChildItem $tmpDir -Directory | Select-Object -First 1).FullName }
    Copy-Item -Path (Join-Path $src "*") -Destination $ImageDir -Recurse -Force
    Remove-Item -Recurse -Force $tmpDir, $tmpZip -ErrorAction SilentlyContinue
    $imageIni = Join-Path $ImageDir "source.properties"
  }

  if (-not (Test-Path $imageIni)) { Fail "The system image finished downloading but is not readable at $ImageDir" }
  Say "  System image ready."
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
if (Test-Path $configPath) {
  # A previous failed run may have written the AVD against a missing image path.
  # Wildcard match instead of a regex so no backslash escaping is involved.
  $wantLine = "image.sysdir.1=$($ImageRel.Replace('\', '/'))/"
  $cfg = @(Get-Content $configPath | Where-Object {
    $_ -notlike 'image.sysdir.1=*' -and $_ -notlike 'hw.cpu.ncore=*' -and $_ -notlike 'hw.ramSize=*'
  })
  $cfg += $wantLine
  $cfg += "hw.cpu.ncore=$Cores"
  $cfg += "hw.ramSize=$Ram"
  $cfg | Set-Content -Path $configPath -Encoding ASCII
}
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
hw.gpu.mode=auto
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
# GPU backend matters a lot on Windows: "host" hands the emulator the desktop
# OpenGL driver directly, which is slow and crash-prone on Intel iGPUs, while
# "angle_indirect" translates to D3D11. Try the good one first and fall back
# only if the emulator dies on startup.
$GpuCandidates = if ($Gpu) { @($Gpu) } else { @("angle_indirect", "host", "swiftshader_indirect") }

$emu = $null
foreach ($gpuMode in $GpuCandidates) {
  $emuArgs = @(
    "-avd", $AvdName,
    "-no-window", "-no-audio", "-no-boot-anim", "-no-metrics",
    "-camera-back", "none", "-camera-front", "none",
    "-skip-adb-auth",
    "-gpu", $gpuMode,
    "-memory", $Ram,
    "-cores", $Cores
  )
  Say "  starting emulator (GPU: $gpuMode, $Cores cores, $Ram MB)..."
  $emu = Start-Process -FilePath $Emulator -ArgumentList $emuArgs -PassThru -WindowStyle Hidden
  $alive = $true
  for ($w = 0; $w -lt 25; $w++) {
    Start-Sleep -Seconds 1
    if ($emu.HasExited) { $alive = $false; break }
  }
  if ($alive) {
    Say "  emulator pid $($emu.Id) using '$gpuMode'"
    break
  }
  Say "  GPU backend '$gpuMode' exited immediately, trying the next one..."
}
if (-not $emu -or $emu.HasExited) { Fail "The emulator could not start with any GPU backend ($($GpuCandidates -join ', '))." }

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

# 720x1600 by default: it is what the Smooth preset streams 1:1, and it costs
# 2.25x less GPU fill + encoder throughput than 1080x2400. Pass -Panel native
# for the full 1080x2400 panel.
if ($Panel -eq "native") {
  $panelCmd = "wm size reset; wm density reset"
  $panelLabel = "native 1080x2400"
} else {
  $panelCmd = "wm size $Panel; wm density 320"
  $panelLabel = "$Panel @ 320dpi"
}
Say "  Android is up. Panel $panelLabel + max media volume..."
& $Adb -s emulator-5554 shell $panelCmd 2>&1 | Out-Null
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
