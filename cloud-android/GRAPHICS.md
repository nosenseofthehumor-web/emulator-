# Games requiring OpenGL ES 3.1

## Backend choice

The headless KVM launcher defaults to `swangle_indirect`: ANGLE's OpenGL ES
implementation over SwiftShader Vulkan. A physical GPU or `/dev/dri` is not
required. Previously cloud runners without a render node selected the legacy
`swiftshader_indirect` GLES backend, which could leave ES 3.1 games incompatible.

This changes the implementation, not `ro.opengles.version`, device identity, or
a game's capability check. Upstream references:

- https://github.com/google/swiftshader/blob/master/README.md — describes
  OpenGL ES 3.1 through ANGLE (SwANGLE).
- https://github.com/aosp-mirror/platform_external_qemu/blob/emu-35-1-release/android/android-ui/modules/aemu-gl-init/src/android/opengl/emugl_config.cpp
  — supports `swangle_indirect` on Linux and selects ANGLE's SwiftShader backend.

`EMU_GPU` remains an operator override. The Actions workflow explicitly selects
SwANGLE for both the clean snapshot builder and live boot. The cache key changes
so an existing legacy-renderer RAM snapshot is not restored. The launcher also
records the renderer with new snapshots and discards RAM (not userdata) if a
later launch requests a different renderer.

If the requested renderer exits immediately, the launcher falls back to legacy
SwiftShader for basic Android access, warns that ES 3.1 games may not work, and
cold-boots instead of loading RAM from another renderer.

## Verification still required

Static checks cannot prove the emulator build or game will support every needed
feature. There is no KVM emulator available in the development sandbox, so an
actual emulator/game launch has not been verified here.

After deploying the updated workflow, start a fresh runner (reconnecting to an
existing runner does not change its renderer). Check:

1. Boot log: `Graphics backend: swangle_indirect`. If it reports legacy fallback,
   inspect the emulator startup error instead of assuming the game is fixed.
2. Doctor `gles-advertised`: Android's encoded maximum version. `196609` is
   ES 3.1 (`3 << 16 | 1`), `196608` is ES 3.0. This is a declaration, not a test
   of EGL context creation.
3. Doctor `gles-context`: SurfaceFlinger's GLES vendor/renderer/version line,
   if exposed by this build. This is the compositor's context, not necessarily
   the maximum a game can create.
4. Launch the game. Its own EGL context and feature checks must succeed. Other
   requirements (ARM translation, texture formats, certification, memory) may
   still prevent it from working, and CPU-rendered gameplay may be very slow.

Do not claim the game is supported merely because the advertised version is
3.1. Do not spoof a higher GLES version to bypass a real missing feature.

The pending cache rebuild also contains the requested 8 GiB data partition.
Without a configured personal backup, rebuilding a runner can reset apps/login.
