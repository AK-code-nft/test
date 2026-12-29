# SnowCircle — Android

Standalone Android app for recording a 60-second circular video, triggering a winter
effect after an audible finger snap, and saving/sharing the processed video through
Android's generic share sheet. It creates a standard video attachment.

- CameraX records MP4 through a native Android capture screen (front camera by default). Permissions are requested when it opens. The winter effect is applied after capture.
- Gallery videos can be processed locally as well. The timeline allows precise manual onset, or snap detection; the effect can also be started during rendering.
- Snow and background strength are independent. Timestamp-based, depth-separated wind-driven flakes and atmospheric mist use the person mask (no radial fallback or face-centered particle suppression).
- The person mask uses an on-device bundled MediaPipe Selfie Segmentation model
  (Apache-2.0); if that model is unavailable, the effect falls back to unmasked snowfall without a portrait halo.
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
