# SnowCircle — Android

Standalone Android app for recording a 60-second circular video, triggering a winter
effect after an audible finger snap, and saving/sharing the processed video through
Android's generic share sheet. It creates a standard video attachment.

- CameraX records MP4 through a native Android capture screen (front camera by default). Permissions are requested when it opens. The winter effect is applied after capture.
- Gallery videos can be processed locally as well. Preview uses the visible source video with native playback audio and a transparent snow layer; a separate playback decoder and audio graph are used only for export. The timeline allows precise manual onset, or snap detection; the effect can also be started during rendering.
- The original video pixels are untouched except where individual snow particles overlap. Independent rear and front layers use depth, flutter, gravity, gusts, and short optical motion blur. The person mask applies only to the transparent rear particle layer. There is no background replacement, fog veil, global color grading, or face-centered filter. Front and rear intensity controls are independent. Foreground particles fall gently down at all intensities. Rear wind and particle density build from the selected/snap trigger point over an adjustable 1–30 second smooth ramp, with deterministic integrated wind displacement. The rear layer also uses three seamless, wind-driven particle fields masked exclusively behind the person, with no background replacement.
- The person mask uses an on-device bundled MediaPipe Selfie Segmentation model
  (Apache-2.0); if that model is unavailable, the effect falls back to unmasked snowfall without a portrait halo.
- The editor decodes the original audio track offline through Android MediaCodec, collecting 5 ms transient energy, crest, high-frequency, rise and decay features. Candidate times and a waveform appear before export; selected onset is reused for preview and export. The heuristic may react to other sharp sounds. Native MediaMetadataRetriever supplies zoomable timeline thumbnails, independent of the playback decoder. The compact editor keeps preview and export controls in view.
- Optional sheep finale: a gradually thickening wind-driven squall with a soft turbulent opacity field and moving powder pockets fully conceals the original scene over about 1.35 seconds (for the default five-second finale). The storm fades gradually over the reveal; 8–42 smaller plush lambs jump from the sides or tumble from above, collide with the large lamb and each other, bounce, spin and roll inside a snowy bowl. Fixed-step cached physics makes the trajectories deterministic and audio cues follow entry into the circle. No subject inpainting, face-centered mask or hard wipe; preview and export use the same video clock. Original scene remains intact before the ending.
- Two independent local effect audio controls. Generated winter wind ramps with the scene and a short gust during the whiteout; each main/small sheep has a timed sampled animal bleat drawn from eight distinct performances, with restrained pitch variation and stereo placement. The lead call is mixed independently, wind is ducked during bleats, and the flock is dynamically gain-staged and compressed; the original-video sound control is independent and native preview audio remains direct. The same video-time cue schedule feeds real-time preview and exported audio.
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
