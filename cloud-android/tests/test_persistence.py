import importlib.util
import io
import os
import shutil
from unittest.mock import patch
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('persistence', Path(__file__).parents[1] / 'persistence.py')
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)


class PersistenceTests(unittest.TestCase):
    def test_key_isolation_and_validation(self):
        self.assertNotEqual(p.session_key('ab' * 32, '0123456789'),
                            p.session_key('ab' * 32, '9876543210'))
        for session in ('', 'shared', '../escape', 'z' * 10):
            with self.assertRaises(ValueError):
                p.session_key('ab' * 32, session)
        with self.assertRaises(ValueError):
            p.session_key('weak', '0123456789')

    def test_roundtrip_and_authentication(self):
        with tempfile.TemporaryDirectory() as temp:
            source, encrypted, out = [Path(temp) / n for n in ('src', 'enc', 'out')]
            source.write_bytes(b'private Google tokens' * 100000)
            key = p.session_key('ab' * 32, '0123456789')
            p.encrypt(source, encrypted, key, b'session:image')
            self.assertNotIn(b'Google tokens', encrypted.read_bytes())
            p.decrypt(encrypted, out, key, b'session:image')
            self.assertEqual(source.read_bytes(), out.read_bytes())
            for bad_key, context in ((bytes(32), b'session:image'), (key, b'other:image')):
                with self.assertRaises(Exception):
                    p.decrypt(encrypted, out, bad_key, context)
                self.assertFalse(out.exists())
            damaged = bytearray(encrypted.read_bytes())
            damaged[100] ^= 1
            encrypted.write_bytes(damaged)
            with self.assertRaises(Exception):
                p.decrypt(encrypted, out, key, b'session:image')
            self.assertFalse(out.exists())

    def test_archive_excludes_ram_and_locks(self):
        for name in ('device.avd/snapshots/ram.bin', 'device.avd/foo.lock', 'device.avd/foo.lock/x'):
            self.assertIsNone(p.archive_filter(tarfile.TarInfo(name)))
        info = tarfile.TarInfo('device.avd/userdata.img')
        self.assertIs(p.archive_filter(info), info)

    def test_rejects_unsafe_archives(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / 'bad.tar.gz'
            for name, kind in (('../escape', tarfile.REGTYPE), ('/tmp/escape', tarfile.REGTYPE),
                               (f'{p.AVD}.avd/link', tarfile.SYMTYPE), ('other.avd/data', tarfile.REGTYPE)):
                with tarfile.open(archive, 'w:gz') as tar:
                    info = tarfile.TarInfo(name)
                    info.type = kind
                    info.linkname = '/etc/passwd'
                    tar.addfile(info)
                with self.assertRaises(ValueError):
                    p.extract_archive(archive, Path(temp) / 'out')

    def test_valid_device_archive(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / 'device.tar.gz'
            with tarfile.open(archive, 'w:gz') as tar:
                for name in (f'{p.AVD}.ini', f'{p.AVD}.avd/config.ini'):
                    data = b'test'
                    info = tarfile.TarInfo(name)
                    info.size = len(data)
                    tar.addfile(info, io.BytesIO(data))
            out = Path(temp) / 'out'
            p.extract_archive(archive, out)
            self.assertEqual((out / f'{p.AVD}.avd/config.ini').read_bytes(), b'test')


class BackupFlowTests(unittest.TestCase):
    def test_save_restore_and_failed_restore_preserves_device(self):
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            root, sdk, ready = temp / 'avd', temp / 'sdk', temp / 'ready'
            props = sdk / 'system-images/android-36/google_apis_playstore/x86_64/source.properties'
            props.parent.mkdir(parents=True)
            props.write_text('Pkg.Revision=1')
            device = root / f'{p.AVD}.avd'
            device.mkdir(parents=True)
            (root / f'{p.AVD}.ini').write_text('path=device')
            (device / 'config.ini').write_text('config')
            (device / 'userdata.img').write_bytes(b'signed-in-account')
            (device / 'snapshots').mkdir()
            (device / 'snapshots/ram').write_bytes(b'clean template memory')
            (root / f'snapshot_{p.AVD}_ok').touch()
            ready.touch()
            stored = temp / 'remote.enc'

            class Store:
                def upload_file(self, source, bucket, key, **kwargs):
                    shutil.copyfile(source, stored)
                def download_file(self, bucket, key, destination):
                    shutil.copyfile(stored, destination)

            env = {'DEVICE_PERSISTENCE_ENABLED': 'true', 'DP_SESSION': '0123456789',
                   'DEVICE_BACKUP_KEY': 'ab' * 32, 'DEVICE_BACKUP_BUCKET': 'private',
                   'DEVICE_BACKUP_ENDPOINT': '', 'ANDROID_AVD_HOME': str(root),
                   'ANDROID_SDK_ROOT': str(sdk)}
            with patch.dict(os.environ, env), patch.object(p, 'READY_FILE', ready), \
                    patch('boto3.client', return_value=Store()), patch.object(p, 'stop_emulator') as stop:
                p.main('save')
                stop.assert_called_once()
                (device / 'userdata.img').write_bytes(b'clean replacement')
                p.main('restore')
                self.assertEqual((device / 'userdata.img').read_bytes(), b'signed-in-account')
                self.assertFalse((device / 'snapshots').exists())
                self.assertFalse((root / f'snapshot_{p.AVD}_ok').exists())
                saved = stored.read_bytes()
                stored.write_bytes(saved[:-20])
                with self.assertRaises(Exception):
                    p.main('restore')
                self.assertEqual((device / 'userdata.img').read_bytes(), b'signed-in-account')
                stored.write_bytes(saved)
                ready.unlink()
                p.main('save')
                self.assertEqual(stored.read_bytes(), saved)
                ready.touch()
                stop.side_effect = RuntimeError('VM still running')
                with self.assertRaises(RuntimeError):
                    p.main('save')
                self.assertEqual(stored.read_bytes(), saved)


if __name__ == '__main__':
    unittest.main()
