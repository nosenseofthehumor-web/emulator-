# Run with Windows PowerShell 5.1 or pwsh. No emulator, Java or Google download.
$ErrorActionPreference = "Stop"
trap {
  $detail = (($_ | Out-String) + $_.ScriptStackTrace).Replace("`r", "").Replace("`n", "%0A")
  Write-Host "::error title=Windows setup regression::$detail"
  exit 1
}
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $here "setup.ps1"), [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw ($errors | Out-String) }
# Load only pure helper function definitions; never execute the launcher.
foreach ($name in @("Test-InstalledImage", "Find-OfficialImage", "Invoke-Adb", "Initialize-EmulatorHome")) {
  $function = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }.GetNewClosure(), $true)
  if (-not $function) { throw "Missing $name" }
  Invoke-Expression $function.Extent.Text
}
function Assert($condition, $message) { if (-not $condition) { throw $message } }
# Order intentionally puts API 34 before 36, and arm64 before x86_64.
$script:manifest = @'
<repository xmlns="urn:test"><remotePackage path="system-images;android-34;google_apis_playstore;x86_64"><archives><archive><complete><size>10</size><checksum type="sha1">aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</checksum><url>old.zip</url></complete></archive></archives></remotePackage>
<remotePackage path="system-images;android-36;google_apis_playstore;arm64-v8a"><archives><archive><complete><size>10</size><checksum type="sha1">aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</checksum><url>arm.zip</url></complete></archive></archives></remotePackage>
<remotePackage path="system-images;android-36;google_apis_playstore;x86_64"><archives><archive><host-os>linux</host-os><complete><size>10</size><checksum type="sha1">aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</checksum><url>linux.zip</url></complete></archive><archive><host-os>windows</host-os><complete><size>100</size><checksum type="sha1">bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb</checksum><url>x86_64/image.zip</url></complete></archive></archives></remotePackage></repository>
'@
function Invoke-WebRequest { param([switch]$UseBasicParsing, $Uri, $TimeoutSec) return @{ Content = $script:manifest } }
$result = Find-OfficialImage
Assert ($result.api -eq 36) "Must prefer API 36, not manifest ordering"
Assert ($result.url -eq "https://dl.google.com/android/repository/sys-img/google_apis_playstore/x86_64/image.zip") "Relative archive URL must resolve against manifest directory"
Assert ($result.size -eq 100 -and $result.algorithm -eq "sha1") "Must retain official integrity metadata"
$script:manifest = $script:manifest.Replace("x86_64/image.zip", "https://untrusted.example/image.zip").Replace("old.zip", "https://untrusted.example/old.zip")
$rejected = $false
try { Find-OfficialImage | Out-Null } catch { $rejected = $true }
Assert $rejected "Must reject non-Google archives"
$temp = Join-Path ([IO.Path]::GetTempPath()) ("droidpocket-test-" + [Guid]::NewGuid().ToString("N"))
try {
  New-Item -ItemType Directory -Path $temp | Out-Null
  $emulatorHome = Join-Path $temp "fresh profile\emulator-home"
  Assert (-not (Test-Path $emulatorHome)) "Fixture must start without an emulator home"
  Initialize-EmulatorHome $emulatorHome
  Assert (Test-Path -LiteralPath $emulatorHome -PathType Container) "Must create emulator home before startup"
  $sentinel = Join-Path $emulatorHome "existing-settings"
  Set-Content -LiteralPath $sentinel -Value "keep"
  Initialize-EmulatorHome $emulatorHome
  Assert ((Get-Content -LiteralPath $sentinel -Raw).Trim() -eq "keep") "Initialization must preserve existing settings"
  Assert (@(Get-ChildItem -LiteralPath $emulatorHome -Force).Count -eq 1) "Must clean up only its own write probe"
  $blocked = Join-Path $temp "not-a-directory"
  Set-Content -LiteralPath $blocked -Value "keep"
  $failed = $false
  try { Initialize-EmulatorHome $blocked } catch { $failed = $true }
  Assert $failed "An invalid emulator home must fail before starting emulator"
  Assert ((Get-Content -LiteralPath $blocked -Raw).Trim() -eq "keep") "Must not replace a conflicting file"
  Set-Content -Path (Join-Path $temp "source.properties") -Value "test"
  Assert (-not (Test-InstalledImage $temp)) "Properties alone must not mean installed"
  Set-Content -Path (Join-Path $temp "system.img") -Value "test"
  Assert (Test-InstalledImage $temp) "Existing image should be reusable"
} finally { Remove-Item -Recurse -Force $temp }
Write-Host "PASS setup syntax, official manifest selection/URL/checksum and installed-image detection"

# Real native stderr regression: must run in Windows PowerShell 5.1, not just
# mocks or pwsh. Node stands in for adb.exe without launching an emulator.
$Adb = (Get-Command node -ErrorAction Stop).Source
$nativeFixture = Join-Path ([IO.Path]::GetTempPath()) ("droidpocket-native-" + [Guid]::NewGuid().ToString("N") + ".cjs")
try {
  Set-Content -Path $nativeFixture -Encoding ASCII -Value 'process.stderr.write("* daemon not running; starting now at tcp:5037\n* daemon started successfully\n"); process.exit(0)'
  $started = Invoke-Adb -Arguments @($nativeFixture)
  Assert ($started.ExitCode -eq 0) "Successful native stderr must not terminate launcher"
  Assert ($started.Diagnostics -match "daemon") "Must retain native diagnostic messages"
  Set-Content -Path $nativeFixture -Encoding ASCII -Value 'process.stderr.write("error: device offline\n"); process.exit(1)'
  $offline = Invoke-Adb -Arguments @($nativeFixture)
  Assert ($offline.ExitCode -eq 1) "Must retain real ADB failures for caller to handle"
  Assert ($offline.Output -ne "1") "stderr must not count as a successful boot result"
  Set-Content -Path $nativeFixture -Encoding ASCII -Value 'console.log(1)'
  $booted = Invoke-Adb -Arguments @($nativeFixture)
  Assert ($booted.ExitCode -eq 0 -and $booted.Output -eq "1") "Boot probe must retain stdout"
} finally { Remove-Item -LiteralPath $nativeFixture -Force }
Assert ($ErrorActionPreference -eq "Stop") "Native helper must not weaken global error handling"
Write-Host "PASS native stderr/exit-code handling, offline boot probes and preference isolation"

Write-Host "PASS missing emulator-home creation, writable preflight and preservation of existing files"
