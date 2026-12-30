# EchoTwin

Build a talking 3D head from a few photos, animate it with speech or a webcam and save its appearance and voice together. EchoTwin runs in Chrome on your device.

[Download the complete app](https://github.com/tbenitz/EchoTwin/archive/refs/heads/main.zip) · [Try the sample photo set](sample-photos)

## Open on a Chromebook

1. Download the ZIP. In Files, extract the whole folder and open **index.html** in Chrome. Keep the **runtime** folder beside the HTML file. You can also serve the repository root as a static website.
2. Click **Speak** to see the built-in four-view character. Drag the head to turn it, click the arrows to step by 30°, or use the rotation button to see every side. Click the angle to face forward. Double-click to reset zoom.
3. For lighter playback on an 8 GB Chromebook, choose **Settings → Performance** and close unused tabs. If WebGPU fails, try CPU under voice acceleration. The preview requires WebGL 2.

![Nine rendered angles and expressions of the built-in example](reference/turns.jpg)

## Make your own head

- In **Avatar → Build 3D head from photos**, select 2–10 JPG, PNG or WebP photos. Start with one straight-on photo and at least one turn. Aim for a front view, both 30–60° turns, and a rear photo. A camera at eye level with diffuse lighting works best. Keep your hair, ears and chin in the frame. Relax your face, look straight ahead and keep your lips together.
- Check the thumbnails. EchoTwin uses the most frontal detected view as the reference and fits the others to it. Choose **Back of head** for the rear photo. To align a full side profile, select **Side profile** and mark the nose tip, the bottom of the chin and the outside corner of the visible eye. Skip blurred shots. Use photos of one person with permission.
- Click **Build 3D head**. The app estimates camera poses, fits a 3D facial mesh from multiple views, separates the head from the background and blends the photographs onto a shaped skull, ears and face. The upper neck bends with the head before the shoulders rotate.
- **Webcam** can capture a three-view set. **Photos** also supports one image for a front-facing portrait. In **Look**, you can rebuild using the current front image. Keep the original side and back photos if you plan to rebuild.
- Under **Motion**, tune turns during speech, lip movement, sync delay, blinking and gaze. **Video** can turn the avatar through 360° during a clip. **Perform** tracks head movement, mouth, eyes and expressions with a webcam.

This is a fitted, photo-textured model. The skull, neck, ears, teeth, tongue and hidden regions are approximations. Hair is mapped onto the head surface. Long hair below the neck, hats, transparent glasses and strong changes in lighting can leave seams or distortions. Uploaded audio uses estimated mouth timing. Generated speech also uses phoneme timing where available.

## Voice and files

Eight English voices, face tracking, image segmentation and the sample avatar are included. **Voice → Clone** uses the [Resonance Live](https://github.com/tbenitz/MegaTTS-Voice-Cloning) engine. Use an authorized recording, record a new sample, or import an existing Resonance profile. Try a quick profile first, then compare it to a trained profile. Compact and Studio offer different trade-offs in conversion time and quality.

### Which voice do I hear?

Choose **Voice → Output voice**. Your custom profiles appear first. Selecting a built-in text voice replaces the current output. The app tries to restore the last selected local profile in this browser. Opening a saved twin restores its bundled voice.

- **Live microphone**. Choose a clone or Resonance profile and press **Start live conversion** in Voice or Perform. Wear headphones. **Hear output** controls monitoring, and **Stop & keep** puts the converted take in the player for playback, video or WAV export. The model works on 160 ms blocks. There is additional delay for processing, buffering and playback. Compare the processing time with 160 ms and watch the queue. If the queue gets too long, the app stops recording and finishes the captured speech. Try **Record & change voice** when live inference cannot keep up.
- **Uploaded or recorded speech**. Select a profile and upload audio or use Record. Conversion runs automatically. **Original** plays the unconverted recording for comparison. After changing the target, press **Convert & play**. The microphone and file paths send speech directly to MeanVC2. Neither invokes a text reader.
- **Typed text**. KittenTTS Nano supplies the reading and articulation. MeanVC2 converts it to the selected target. Reader audio is not mixed into the output, but some cadence, pronunciation and pitch can remain. **Voice → Tuning → Text reader** controls the first stage. Auto estimates a reader from the pitch of the first recording for newly created profiles when possible. Imported profiles without pitch information default to a midrange reader. Changing this setting leaves the output speaker selected. This build does not use Pocket TTS.

The first clone needs a speaker encoder of about 387 MB. Compact conversion uses about 74 MB of model files. Studio uses about 184 MB. These downloads require an internet connection unless you import the matching model packs in **Settings → Manage model files**. The app tries to cache installed models in browser storage. Optional conversation mode sends chat text to the endpoint you configure. Face fitting, recording, profile creation and speech conversion run locally.

- **Save** stores the twin in this browser. Moving the app, changing site or clearing browser data may make local saves unavailable.
- **Export twin** creates a portable .echotwin file with the fitted model, front image, textures, voice profile, calibration, settings and script. You can include conversion models for offline use. Keep this file private. Reopen it with **Library → Import .echotwin**.
- **GLB** exports the model with facial morph targets. Live gaze, the full movement system and the voice work inside EchoTwin. **WebM** saves rendered video with sound. You can also download **WAV** audio or a still image.

## Project files

The prebuilt app is in **index.html** and **runtime/**. It needs no installation or server. To edit the source, use Node with `npm ci` followed by `npm run build`. The optional command `npm run offline` also creates a standalone **dist/EchoTwin.html** for transfer. The numbered voice and tracker scripts are prepackaged dependencies. Keep them in their current order.

The face rig uses Three.js, MediaPipe Face Landmarker and Google’s multiclass selfie segmentation model. Speech includes KittenTTS Nano, phonemizer.js with eSpeak NG, ONNX Runtime Web and the Resonance Live adaptation of MeanVC2. See **Settings → Credits & licenses** for attribution and license texts. The example photos depict a fictional character.

### Live conversion implementation

The files in **live/** adapt the [Resonance Live streaming pipeline](https://github.com/tbenitz/MegaTTS-Voice-Cloning/tree/1b13921/src) for local files. AudioWorklet handles microphone blocks and buffered output. A persistent model worker applies the selected speaker embedding and optional trained adapter. On compatible devices another worker encodes incoming blocks concurrently. Both modes share the same Compact model files. The packaged bridge exposes only compressed worker resources, WASM and the verified graph set to the live module. When updating the prebuilt voice runtime, also check the worker entry point in **live/inference.worklet**.
