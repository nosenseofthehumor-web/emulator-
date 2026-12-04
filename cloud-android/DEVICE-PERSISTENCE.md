# Keep Google Play sign-in and apps between runners

## Status and storage choice

The workflow supports **private S3-compatible storage with client-side encryption**.
This keeps the existing on-demand runners. It does not store Gmail passwords
separately: the saved Android disk contains sensitive account tokens and app data.
**Persistence stays disabled until storage and secrets are configured.** There is
no external bucket provisioned by this repository and no extra service to bill
automatically. S3/object storage may incur storage and transfer charges.

Do not put signed-in device disks in Git, GitHub artifacts, or the shared clean
boot cache. The clean cache is saved before personal disks are restored.

## One-time operator setup

1. Create a **private** S3-compatible bucket. Block public access, enable
   versioning, and choose a lifecycle/retention policy appropriate for account
   data (including old versions). Abort incomplete multipart uploads after a day.
2. Create storage credentials scoped only to this bucket/prefix. Required S3
   permissions: GetObject, PutObject, AbortMultipartUpload on `devices/*`,
   plus ListBucket / ListBucketMultipartUploads if required by your provider.
   Missing-object checks must distinguish a missing key from access denied.
3. In **GitHub repository Settings → Secrets and variables → Actions**, set:

   | Secret | Value |
   | --- | --- |
   | `DEVICE_BACKUP_BUCKET` | Bucket name |
   | `DEVICE_BACKUP_ENDPOINT` | HTTPS endpoint for non-AWS S3; omit for AWS |
   | `DEVICE_BACKUP_ACCESS_KEY_ID` | Restricted storage access key |
   | `DEVICE_BACKUP_SECRET_ACCESS_KEY` | Restricted storage secret |
   | `DEVICE_BACKUP_KEY` | Random 32-byte hex value (`openssl rand -hex 32`) |

   Set repository variables:
   - `DEVICE_BACKUP_REGION`: provider's region (default `us-east-1`).
   - `DEVICE_PERSISTENCE_ENABLED`: `true`, **only after all settings are ready**.

   Enter credentials in GitHub settings, never in chat or source files. Keep an
   offline copy of the encryption key. Rotation without migration makes existing
   backups unreadable. Storage credentials and encryption keys are separate.
4. Start Android using your usual code, log in to Google once, then use the
   app's Stop control or allow idle shutdown. Wait for the workflow's
   **Save encrypted private Android device after shutdown** step to succeed.
5. Start again with **the exact same code**. Check for
   `Restored private Android device` in workflow logs and verify Play Store
   remains signed in. Check an installed app and its data as well.

No encryption key, bucket or credentials are exposed to browser code or Vercel.
The existing server-derived session ID selects a private object prefix and a
separately derived encryption key. Do not share your startup code: it grants
access to your device. Use a long random code, not an easily guessed PIN.

## Safety and limitations

- AES-256-GCM authenticates the entire archive before it is extracted. Changing
  the session or image context fails authentication. Plaintext exists only in a
  restricted temporary directory on the runner and the active Android disk.
- Only stopped disks are backed up. Save refuses while QEMU is still running.
  RAM snapshots and locks are excluded. Restored devices cold-boot, rather than
  loading clean-template RAM on top of personal disks.
- Normal idle and bridge/API stops allow a save step to finish before the job
  ends. A session time limit stops the bridge early to leave backup time.
- **There is no live/periodic backup.** A runner crash, forced cancellation,
  network outage, quota problem, or hard timeout can lose changes since the last
  successful shutdown backup. GitHub cancellation cleanup has a limited grace
  period. Do not use Cancel workflow as your routine Stop control.
- Multi-GB backups add shutdown/start time and need temporary disk space. A
  failed atomic object upload leaves the previous object intact; use bucket
  versioning to recover from application-level problems.
- Restore errors (including permissions, wrong key or corruption) fail boot
  instead of silently replacing the saved device with a clean one. Boot failure
  does not overwrite an existing backup. A genuine missing object starts clean.
- Backups are bound to the installed image's `source.properties` hash. A clean
  snapshot cache-key bump alone does not erase sign-in. An Android system-image
  change starts a new namespace; old backups remain for deliberate migration.
- Google can still require reauthentication. Emulator compatibility and game
  graphics requirements are unrelated to saving accounts.
- Changing the server's session seed (`WAKE_SECRET`/fallback) changes which device
  a code selects. Keep it stable. There is no code-recovery/migration UI yet.
- To delete saved account data, delete **all versions** under the session's
  `devices/v1/<session>/` prefix, then stop/delete any active runner disk. To
  disable new saves/restores, set `DEVICE_PERSISTENCE_ENABLED` to `false`.

## Tests

```sh
python3 -m pip install -r cloud-android/persistence-requirements.txt
python3 -m unittest discover -s cloud-android/tests -v
```

Unit tests do not substitute for the save/restart/restore acceptance check above
against a configured private bucket and a real emulator.
