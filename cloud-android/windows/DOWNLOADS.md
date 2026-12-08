# Windows first-run image download

The updated launcher resolves official stable Google Play x86_64 images (API
36, then 35/34 if unavailable) from Google's metadata. It downloads one selected
archive, not multiple API images in sequence. It still requires a large initial
Google download; no claim is made that a slow Google/CDN connection is fixed.

Downloads use the bundled Node runtime and built-in HTTP/HTTPS, not synchronous
WebClient or SDK Manager's opaque transfer. Console progress shows actual
manifest size, bytes, speed and ETA. The destination is:

    %LOCALAPPDATA%\DroidPocket\downloads

`.part` and its identity metadata survive interruption. Relaunch the updated
launcher to resume using HTTP Range; a server that ignores Range safely restarts
that archive. Four bounded attempts with 30-second inactivity timeouts handle
transient failures. Full size and official SHA-1/SHA-256 are verified before
extraction. Changed archive identity discards incompatible partial data; corrupt
completed archives are redownloaded. A valid cached ZIP is reused on extraction
retry, and existing usable API 36/35/34 installations are reused without fetching
another image. Old SDK Manager/TEMP downloads cannot necessarily be resumed by
this new path because their archive identity and partial-file layout differ.

A per-user mutex prevents simultaneous image setup. Free space is checked on
the destination volume before download/extraction (at least 10 GB, or four times
archive size). Extraction is staged and source.properties is written last, so a
cancelled copy is not considered installed. No AVD, accounts or user-data disk
is removed. Google SDK terms require acceptance before a new download.

The verified ZIP remains cached for repair. After successful setup you may
remove only the `downloads` folder to recover space, at the cost of losing
resume/repair cache. Do not delete the application or AVD folder to fix a slow
download. Uninstalling removes the application folder, including cached partials.

## Validation

- `node --import tsx --test tests/windowsImageDownload.test.ts`: local HTTP
  fixtures exercise resume, ignored/invalid ranges, interrupted transfers,
  checksum rejection, archive reuse and changed manifest identity.
- `powershell -NoProfile -File cloud-android/windows/test-setup.ps1`: parses the
  launcher and tests only metadata/installed-image helpers with mocked XML;
  no emulator, Google download or changes to user data.
- Windows setup CI runs these tests on Windows PowerShell 5.1 and Node 22.
  Release workflow repeats the PowerShell helper tests and includes the new
  downloader in the installer payload.

An actual multi-GB Google download and emulator boot on a user's Windows PC
remain separate end-to-end checks; local fixture tests do not measure bandwidth.
