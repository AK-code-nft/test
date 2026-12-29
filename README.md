# SnowCircle — Android

Standalone Android app for recording a 60-second circular video, triggering a winter
effect after an audible finger snap, and saving/sharing the processed video through
Android's share sheet. It sends a normal video attachment to Viber, not a native
Viber video note.

- CameraX records MP4 through a native Android capture screen (front camera by default). Permissions are requested when it opens. The winter effect is applied after capture.
- Gallery videos can be processed locally as well.
- Snow and background strength are independent, with a manual trigger as a fallback.
- The person mask uses an on-device bundled MediaPipe Selfie Segmentation model
  (Apache-2.0); if that model is unavailable, the effect falls back to a soft portrait mask.
- The snap detector uses transient energy, spectral features and adjustable sensitivity.
  It is heuristic and may also respond to other sharp sounds.
- The APK has no Internet permission; video and audio stay on the device.
- MediaRecorder chooses MP4 if the Android WebView supports it, otherwise WebM.

## Build

The GitHub Actions workflow `Build SnowCircle APK` builds an installable signed debug APK
and uploads it as an artifact named `SnowCircle-APK`. It bundles the pinned
`@mediapipe/selfie_segmentation@0.1.1675465747` package locally before building.
Run on the `snowcircle` branch or manually from Actions.

For local builds: use JDK 17, Android SDK 35, Gradle 8.9, and Node.js 22.
Run the model bundling step in the workflow, followed by `gradle assembleDebug`.

## Verification

JavaScript syntax and a mocked media/recording workflow have been checked.
The Android APK still needs installation and camera, microphone,
codec, segmentation and snap tests on actual Android hardware.
