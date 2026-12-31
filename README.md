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
- Optional sheep finale: a turbulent snow curtain fully conceals the source scene before quietly revealing a photographic open winter meadow. One lead lamb and 8–42 smaller living-looking lambs move through the view, using nine photographic animation poses (head/ear turns, running strides, leap, aerial and landing), independent movement, ground shadows, jumps and playful tumbles. The camera circle is a clip only, with no screen-edge walls: lambs run in and out of frame. Several depth lanes, local dodges, and deterministic simulation keep motion and entry-triggered bleats aligned during preview and export. The source background remains intact before the ending.
- A thin neutral circular rim with playback progress is composed into the square video attachment. No proprietary messenger interface or special native video-message format is reproduced.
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

- Festive finale: all regular lambs have red Santa hats. One random guest in a black leather party costume with shiny decorative chain accessories runs through the scene; its selection remains stable during preview, timeline scrubbing and export of the same clip.

- v2.6: precomputed, anatomy-aligned intermediate pose frames and simulation-clock interpolation. Stable pivot, slower stride cycle, eased transitions between takeoff, landing and running; no per-frame morphing work on Android.

- v2.7: original chubby, stylized 3D sheep rig with articulated legs, floppy ears, soft Santa hats and decorative guest costume. True rendered animation loops for running, airborne jumps, falls, crouches, rolls, flops and sitting. Scene uses slower, varied trajectories; many sheep drop out of the sky and land, roll or remain sprawled on the snowy meadow.
  The original procedural rig can be regenerated with Blender 4.3:
  `SC_RENDER_DIR=/tmp/snowcircle-rig blender -b -t 6 --python tools/render_sheep.py`,
  then `SC_RENDER_DIR=/tmp/snowcircle-rig python tools/pack_sheep.py` (Pillow and NumPy).

- v2.8: plush toy makeover, with dense softly curled fleece fibers, padded hanging ears, fabric paws, an inset velvet face, small black bead eyes, stitched nose and smile, and a fluffy floppy Santa hat. All running, falling, rolling and resting clips are preserved. The guest has a compact running-only atlas for lower memory use.

- v2.9: premium photographic plush toy cutouts with festive red caps and one
  randomly chosen fancy-dress cameo, substantially larger foreground and hero
  sheep, editable size control (75–145%), smooth continuous soft-toy bouncing,
  squash, tipping, free-fall and rolling. Each toy keeps one photographic
  identity throughout the motion; preview and export use the same timeline.

- v2.10: guest toy artwork updated: uncovered fluffy plush body, small decorative black collar and paw bands with silver chains. Normal Santa toy atlas and all animations remain unchanged.

- v2.11: optional photo background from Android image picker, separate background
  settings, on-device soft person mask and camera-motion path. The source clip is
  analyzed using masked peripheral feature matches, robust 2-D similarity fitting
  (translation, roll and apparent zoom), smoothed against the original timestamps.
  The same cached path is used in preview, seeks and export. Photo margins adapt
  to the motion, unreliable motion is held rather than invented. Optional blur,
  zoom, movement strength, original-background return and photo in sheep finale.
  A still photo does not contain unseen viewpoints or actual 3-D depth; pans are
  bounded by the photo and textureless/occluded footage may not track.

### 2.12
- Cache time-stamped segmentation mattes during the local video scan; use nearest frames and track the person's texture to align the matte with the current source picture in preview/export. Clean soft edge pixels; use a gentler default crop/blur and limit automatic background magnification.
- Single chain-accessory guest uses the near lane and a continuous slightly slower pass (up to 0.48 s extra); other sheep keep their existing choreography.

### 2.13
- Replace mechanically alternating entrances and evenly spaced lanes with per-video seeded randomized bursts, asymmetric clusters, continuous depth, varied timings and individual rolls/landings. Preview, seeks, rendering and audio share the same seed.
- Give the single chain-accessory plush sheep a black leather Santa hat with white plush trim, pom-pom, studs and ring. Preserve the slightly extended foreground pass from 2.12.

### 2.14
- The black-hatted special guest is now an Easter egg, not a foreground overlay: briefly crosses the front row while airborne, drops into middle depth, bounces, rolls, then runs beyond the side of the shot, naturally occluded by nearer sheep.
- One slightly larger guest, never larger than the lead. Same deterministic trajectory drives the arrival sound and renders identically during seeks and export.

### 2.15
- Make the special guest visibly foregrounded only for a bounded punchline: fall, bounce, briefly rock on its paws, then roll into normal depth and leave. The highlighted portion is explicitly rendered above the flock; the later animation uses ordinary depth sorting.

### 2.16
- Make the special guest subtle: regular scale, no pause or tumble. It lands, takes a couple of hops toward one side, smoothly turns around and hops out in the opposite direction. It briefly passes in front for only a few tenths of a second before normal depth sorting resumes.

### 2.17
- Enhance the single festive guest plush with black leather chest straps, metal rings, studs and more visible linked cuffs while retaining its black Santa hat and the subtle 2.16 cameo choreography.

### 2.18
- Cameo controls in Finale: black leather or traditional red Santa hat, 0–200% route duration (0% turns the cameo into a normal sheep), and automatic/far/middle/front depth. Default retains 2.17 movement; the preview and export share the selected choreography and sound cues.

### 2.19
- Split finale controls into flock and special guest pages. Replace all four finale sliders with explicit minus/plus controls; vertical swipes cannot adjust them. Preserve ranges, values, preview and render behavior.
