#!/usr/bin/env python3
"""Private, authenticated per-session Android disk backups. Never back up a live VM."""
import hashlib
import hmac
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import time

MAGIC = b"DPAVD001"
CHUNK = 1024 * 1024
AVD = "droidpocket_a36"
READY_FILE = Path("/tmp/droidpocket-device-ready")


def session_key(master, session):
    if not re.fullmatch(r"[0-9a-f]{10}", session):
        raise ValueError("A code-linked session is required; shared devices cannot be saved")
    if not re.fullmatch(r"[0-9a-fA-F]{64}", master):
        raise ValueError("DEVICE_BACKUP_KEY must be a random 32-byte hex key")
    return hmac.digest(bytes.fromhex(master), f"droidpocket-device-v1:{session}".encode(), "sha256")


def encrypt(source, target, key, context):
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    nonce = os.urandom(12)
    cipher = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    cipher.authenticate_additional_data(context)
    with open(source, "rb") as src, open(target, "wb") as dst:
        dst.write(MAGIC + nonce)
        while chunk := src.read(CHUNK):
            dst.write(cipher.update(chunk))
        dst.write(cipher.finalize())
        dst.write(cipher.tag)


def decrypt(source, target, key, context):
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    size = Path(source).stat().st_size
    if size < len(MAGIC) + 12 + 16:
        raise ValueError("Truncated backup")
    try:
        with open(source, "rb") as src, open(target, "wb") as dst:
            if src.read(len(MAGIC)) != MAGIC:
                raise ValueError("Unknown backup format")
            nonce = src.read(12)
            src.seek(-16, 2)
            tag = src.read(16)
            cipher = Cipher(algorithms.AES(key), modes.GCM(nonce, tag)).decryptor()
            cipher.authenticate_additional_data(context)
            src.seek(len(MAGIC) + 12)
            remaining = size - len(MAGIC) - 12 - 16
            while remaining:
                chunk = src.read(min(remaining, CHUNK))
                if not chunk:
                    raise ValueError("Truncated backup")
                remaining -= len(chunk)
                dst.write(cipher.update(chunk))
            dst.write(cipher.finalize())
    except Exception:
        Path(target).unlink(missing_ok=True)
        raise


def archive_filter(info):
    parts = Path(info.name).parts
    if "snapshots" in parts or any(p.endswith(".lock") for p in parts):
        return None
    if not (info.isfile() or info.isdir()):
        raise ValueError("Unexpected non-file in AVD")
    return info


def extract_archive(archive, destination):
    # Authenticate the entire encrypted file BEFORE invoking this function.
    with tarfile.open(archive, "r:gz") as tar:
        for member in tar.getmembers():
            parts = Path(member.name).parts
            if (not parts or Path(member.name).is_absolute() or ".." in parts
                    or parts[0] not in (f"{AVD}.avd", f"{AVD}.ini")
                    or not (member.isfile() or member.isdir())):
                raise ValueError("Unsafe backup archive")
        # Do not extract links, ownership or executable modes from an archive.
        # The destination is a fresh private staging directory.
        destination = Path(destination)
        destination.mkdir(parents=True, exist_ok=True)
        for member in tar.getmembers():
            target = destination / member.name
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(member) as source, open(target, "xb") as output:
                    shutil.copyfileobj(source, output, CHUNK)
                target.chmod(0o600)
    for required in (f"{AVD}.ini", f"{AVD}.avd/config.ini"):
        if not (Path(destination) / required).is_file():
            raise ValueError("Incomplete device backup")


def stop_emulator():
    adb = str(Path(os.environ["ANDROID_SDK_ROOT"]) / "platform-tools/adb")
    subprocess.run([adb, "-s", "emulator-5554", "shell", "sync"], timeout=15, check=False,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run([adb, "-s", "emulator-5554", "emu", "kill"], timeout=15, check=False,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        result = subprocess.run(["pgrep", "-f", "qemu-system-"], capture_output=True)
        if result.returncode == 1:
            return
        if result.returncode != 0:
            raise RuntimeError("Cannot check emulator state")
        time.sleep(1)
    raise RuntimeError("Emulator still running; refusing to back up live disks")


def main(action):
    if os.environ.get("DEVICE_PERSISTENCE_ENABLED") != "true":
        print("Device persistence is not configured; this runner remains temporary.")
        return
    session = os.environ.get("DP_SESSION", "")
    key = session_key(os.environ.get("DEVICE_BACKUP_KEY", ""), session)
    bucket = os.environ["DEVICE_BACKUP_BUCKET"]
    root = Path(os.environ["ANDROID_AVD_HOME"]).resolve()
    sdk = Path(os.environ["ANDROID_SDK_ROOT"])
    images = sorted(sdk.glob("system-images/**/source.properties"))
    if len(images) != 1:
        raise RuntimeError("Cannot uniquely identify Android system image")
    image = hashlib.sha256(images[0].read_bytes()).hexdigest()
    context = f"device-v1:{session}:{image}".encode()
    object_key = f"devices/v1/{session}/{image}/latest.avd.enc"
    endpoint = os.environ.get("DEVICE_BACKUP_ENDPOINT") or None
    if endpoint:
        from urllib.parse import urlparse
        parsed = urlparse(endpoint)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Backup endpoint must be HTTPS without embedded credentials")
    import boto3
    from botocore.config import Config
    from botocore.exceptions import ClientError
    client = boto3.client("s3", endpoint_url=endpoint,
                          config=Config(retries={"max_attempts": 3}, connect_timeout=20,
                                        read_timeout=120))
    root.parent.mkdir(parents=True, exist_ok=True)
    # Only temporary runner disk holds plaintext; none is uploaded to Actions.
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="device-backup-", dir=root.parent) as temp:
        temp = Path(temp)
        encrypted = temp / "device.enc"
        archive = temp / "device.tar.gz"
        if action == "restore":
            try:
                client.download_file(bucket, object_key, str(encrypted))
            except ClientError as error:
                if str(error.response["Error"]["Code"]) in ("404", "NoSuchKey", "NotFound"):
                    print("No saved device for this code and Android image; starting clean.")
                    return
                raise
            decrypt(encrypted, archive, key, context)
            staged = temp / "restored"
            staged.mkdir()
            extract_archive(archive, staged)
            # The clean template is throwaway. Never resume its RAM over restored disks.
            root.mkdir(exist_ok=True)
            for name in (f"{AVD}.avd", f"{AVD}.ini"):
                old = root / name
                if old.is_dir():
                    shutil.rmtree(old)
                else:
                    old.unlink(missing_ok=True)
                (staged / name).replace(old)
            (root / f"snapshot_{AVD}_ok").unlink(missing_ok=True)
            print("Restored private Android device; cold boot will retain accounts and apps.")
        elif action == "save":
            if not READY_FILE.is_file():
                print("Device did not finish booting; preserving previous backup.")
                return
            stop_emulator()
            with tarfile.open(archive, "w:gz", compresslevel=1) as tar:
                for name in (f"{AVD}.ini", f"{AVD}.avd"):
                    tar.add(root / name, arcname=name, filter=archive_filter)
            encrypt(archive, encrypted, key, context)
            # S3 completes a multipart upload atomically: failed uploads do not
            # replace the last good device. Enable bucket versioning as well.
            client.upload_file(str(encrypted), bucket, object_key,
                               ExtraArgs={"ContentType": "application/octet-stream"})
            print("Encrypted Android device saved for this code.")
        else:
            raise ValueError("Expected restore or save")


if __name__ == "__main__":
    import sys
    main(sys.argv[1])
