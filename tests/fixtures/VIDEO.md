# H.264 display smoke-test fixture

`video-h264.json` is generated test-pattern video, not user or device data.
It contains six Annex B baseline H.264 frames each at 180x320, 320x180,
and 1920x1080. SPS/PPS are stored separately, as in scrcpy's configuration
packets; each sequence starts with a keyframe. Payloads are base64 encoded.

Generated with FFmpeg / libx264 using:

```sh
ffmpeg -f lavfi -i testsrc2=size=WIDTHxHEIGHT:rate=10 -frames:v 6 \
  -c:v libx264 -preset ultrafast -tune zerolatency -profile:v baseline -crf 35 \
  -x264-params aud=1:keyint=10:bframes=0:threads=1 -f h264 output.h264
```

Split at access-unit delimiters (NAL type 9); configuration is NAL types 7/8.
No FFmpeg executable or downloaded package is included in Git.
