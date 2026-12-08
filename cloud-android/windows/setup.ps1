# DroidPocket for Windows — first-run setup + launcher.
# Runs from the folder the .exe extracted to (or from %LOCALAPPDATA%\DroidPocket).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1
#
# What it does:
#   1. Verifies hardware acceleration (WHPX). Tells you the exact fix if missing.
#   2. Downloads the Android 16 Play Store system image ONCE (Google's licence
#      forbids us shipping it inside the installer).
#   3. Creates the AVD by hand (no Android Studio needed).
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

function Initialize-EmulatorHome([string]$Directory) {
  # Setting ANDROID_EMULATOR_HOME does not create it. The emulator needs its
  # parent directory before creating emu-last-feature-flags.protobuf.lock.
  [System.IO.Directory]::CreateDirectory($Directory) | Out-Null
  $probe = Join-Path $Directory (".write-check-" + [Guid]::NewGuid().ToString("N"))
  try {
    [System.IO.File]::WriteAllText($probe, "")
  } finally {
    if (Test-Path -LiteralPath $probe) { Remove-Item -LiteralPath $probe -Force -ErrorAction Stop }
  }
}

function Invoke-Adb([string[]]$Arguments) {
  # Windows PowerShell 5.1 turns redirected native stderr into ErrorRecords,
  # including ADB's successful daemon startup messages. Decide success from the
  # exit code, not the presence of stderr. Keep this preference local so actual
  # PowerShell/file errors elsewhere still stop setup.
  $ErrorActionPreference = "Continue"
  $PSNativeCommandUseErrorActionPreference = $false
  if (-not (Test-Path -LiteralPath $Adb -PathType Leaf)) { throw "ADB executable is missing at $Adb" }
  $lines = @(& $Adb @Arguments 2>&1)
  $code = $LASTEXITCODE
  if ($null -eq $code) { throw "Could not execute ADB at $Adb" }
  return @{
    ExitCode = $code
    Output = (($lines | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) | Out-String).Trim()
    Diagnostics = ($lines | Out-String).Trim()
  }
}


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
try {
  Initialize-EmulatorHome $env:ANDROID_EMULATOR_HOME
} catch {
  Fail "Cannot prepare emulator settings folder '$env:ANDROID_EMULATOR_HOME': $($_.Exception.Message). No Android data was reset."
}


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
# Resolve metadata before transferring the large archive. Download into the
# stable application cache, never TEMP, and keep partial files across launches.
$ImageCache = Join-Path $Root "downloads"
$ImageRel = "system-images\android-36\google_apis_playstore\x86_64"
$ImageDir = Join-Path $Sdk $ImageRel
$Node = Join-Path $Root "node\node.exe"
$Downloader = Join-Path $Root "download-image.mjs"

function Test-InstalledImage($dir) {
  return ((Test-Path (Join-Path $dir "source.properties")) -and (Test-Path (Join-Path $dir "system.img")))
}

# Reuse an already installed fallback too; do not fetch API 36 again on every
# launch of a previous API 35/34 installation. Never touch the AVD/userdata here.
foreach ($api in @(36, 35, 34)) {
  $rel = "system-images\android-$api\google_apis_playstore\x86_64"
  if (Test-InstalledImage (Join-Path $Sdk $rel)) { $ImageRel = $rel; break }
}
$ImageDir = Join-Path $Sdk $ImageRel

function Find-OfficialImage {
  $base = "https://dl.google.com/android/repository/sys-img/google_apis_playstore/"
  foreach ($manifest in @("sys-img2-3.xml", "sys-img2-2.xml", "sys-img2-1.xml")) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri ($base + $manifest) -TimeoutSec 30
      [xml]$xml = $response.Content
    } catch { continue }
    foreach ($api in @(36, 35, 34)) {
      foreach ($pkg in $xml.SelectNodes("//*[local-name()='remotePackage']")) {
        if ($pkg.GetAttribute("path") -ne "system-images;android-$api;google_apis_playstore;x86_64") { continue }
        $channel = $pkg.SelectSingleNode("*[local-name()='channelRef']")
        if ($channel -and $channel.GetAttribute("ref") -ne "channel-0") { continue }
        foreach ($archive in $pkg.SelectNodes(".//*[local-name()='archive']")) {
          $hostNode = $archive.SelectSingleNode("*[local-name()='host-os']")
          if ($hostNode -and $hostNode.InnerText -ne "windows") { continue }
          $complete = $archive.SelectSingleNode("*[local-name()='complete']")
          if (-not $complete) { continue }
          $urlNode = $complete.SelectSingleNode("*[local-name()='url']")
          $sizeNode = $complete.SelectSingleNode("*[local-name()='size']")
          $hashNode = $complete.SelectSingleNode("*[local-name()='checksum']")
          if (-not $urlNode -or -not $sizeNode -or -not $hashNode) { continue }
          $uri = [Uri]::new([Uri]($base + $manifest), $urlNode.InnerText.Trim())
          if ($uri.Scheme -ne "https" -or $uri.Host -ne "dl.google.com") { continue }
          $algorithm = $hashNode.GetAttribute("type").ToLower().Replace("-", "")
          if (-not $algorithm) { $algorithm = "sha1" }
          if ($algorithm -notin @("sha1", "sha256")) { continue }
          return @{ api = $api; url = $uri.AbsoluteUri; size = [long]$sizeNode.InnerText;
            checksum = $hashNode.InnerText.Trim(); algorithm = $algorithm }
        }
      }
    }
  }
  throw "Cannot resolve an official Play Store x86_64 image. Check your connection to dl.google.com and relaunch. No large download was started."
}

$imageMutex = New-Object System.Threading.Mutex($false, "Local\DroidPocketImageSetup")
$imageLockHeld = $false
try {
  Say "Checking for another DroidPocket image setup..."
  try { $imageLockHeld = $imageMutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $imageLockHeld = $true }
  if (-not $imageLockHeld) { throw "Another DroidPocket setup is downloading/extracting the image. Keep that window open, or close it before relaunching." }
if (-not (Test-InstalledImage $ImageDir)) {
  try {
    if (-not (Test-Path $Node) -or -not (Test-Path $Downloader)) { throw "Download helper is missing. Install the updated DroidPocket package." }
    Say "Resolving the official Android Play Store image..."
    $pick = Find-OfficialImage
    $ImageRel = "system-images\android-$($pick.api)\google_apis_playstore\x86_64"
    $ImageDir = Join-Path $Sdk $ImageRel
    New-Item -ItemType Directory -Force -Path $ImageCache | Out-Null
    Say "Android $($pick.api) + Play Store archive: $([math]::Round($pick.size / 1GB, 2)) GB."
    Say "The archive is large; download time depends on your connection to Google."
    Say "Interrupted downloads resume from $ImageCache when you relaunch."
    Say "Google Android SDK terms: https://developer.android.com/studio/terms"
    $licenseFile = Join-Path $Root ".android-sdk-terms-accepted"
    if (-not (Test-Path $licenseFile)) {
      $accept = Read-Host "Read and accept Google's Android SDK terms to download? [y/N]"
      if ($accept -notmatch '^[yY]$') { throw "Download cancelled; no Android image was changed." }
      Set-Content -Path $licenseFile -Value ([DateTime]::UtcNow.ToString("o")) -Encoding ASCII
    }
    # Allow room for archive + extraction + installed image. Conservative check
    # on the actual destination volume; existing files and AVD are not deleted.
    $drive = [System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($ImageCache))
    $required = [long]([math]::Max(10GB, $pick.size * 4))
    if ($drive.AvailableFreeSpace -lt $required) { throw "Free at least $([math]::Ceiling($required / 1GB)) GB on $($drive.Name) for download and extraction, then relaunch." }
    $archive = Join-Path $ImageCache ("android-$($pick.api)-" + $pick.checksum + ".zip")
    $options = @{ url = $pick.url; destination = $archive; size = $pick.size; checksum = $pick.checksum; algorithm = $pick.algorithm }
    $optionsFile = Join-Path $ImageCache "image-download.json"
    $options | ConvertTo-Json | Set-Content -Path $optionsFile -Encoding UTF8
    & $Node $Downloader $optionsFile
    if ($LASTEXITCODE -ne 0) { throw "Download interrupted. Relaunch DroidPocket to resume; do not uninstall or delete the downloads folder." }
    $stage = Join-Path $ImageCache "extracting"
    if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
    Say "Extracting verified archive (this can take several minutes)..."
    Expand-Archive -LiteralPath $archive -DestinationPath $stage -Force
    $properties = @(Get-ChildItem -Path $stage -Filter source.properties -Recurse)
    $src = $properties | Where-Object { Test-Path (Join-Path $_.DirectoryName "system.img") } | Select-Object -First 1
    if (-not $src) { throw "Archive does not contain a usable image. Verified archive retained for retry." }
    New-Item -ItemType Directory -Force -Path $ImageDir | Out-Null
    # Write source.properties LAST. A cancelled copy must not look installed.
    Remove-Item -LiteralPath (Join-Path $ImageDir "source.properties") -Force -ErrorAction SilentlyContinue
    Get-ChildItem -LiteralPath $src.DirectoryName | Where-Object { $_.Name -ne "source.properties" } | Copy-Item -Destination $ImageDir -Recurse -Force
    Copy-Item -LiteralPath $src.FullName -Destination (Join-Path $ImageDir "source.properties") -Force
    Remove-Item -Recurse -Force $stage
    Say "Android image ready. Verified archive kept for repair/reuse."
  } catch { throw }
}
} catch { Fail $_.Exception.Message }
finally { if ($imageLockHeld) { $imageMutex.ReleaseMutex() }; $imageMutex.Dispose() }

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
$adbStart = Invoke-Adb -Arguments @("start-server")
if ($adbStart.ExitCode -ne 0) { Fail "ADB server could not start (exit $($adbStart.ExitCode)): $($adbStart.Diagnostics)" }

$booted = $false
for ($i = 0; $i -lt 180; $i++) {
  Start-Sleep -Seconds 2
  if ($emu.HasExited) { Fail "The emulator exited. Run '$Emulator' manually to see the error." }
  # A temporarily offline/missing device is normal while Android boots.
  $probe = Invoke-Adb -Arguments @("-s", "emulator-5554", "shell", "getprop", "sys.boot_completed")
  $state = if ($probe.ExitCode -eq 0) { $probe.Output } else { "" }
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
Invoke-Adb -Arguments @("-s", "emulator-5554", "shell", $panelCmd) | Out-Null
Invoke-Adb -Arguments @("-s", "emulator-5554", "shell", "settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0") | Out-Null
Invoke-Adb -Arguments @("-s", "emulator-5554", "shell", "cmd media_session volume --stream 3 --set 15") | Out-Null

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
  Invoke-Adb -Arguments @("-s", "emulator-5554", "emu", "kill") | Out-Null
  if (-not $emu.HasExited) { $emu.Kill() }
}
