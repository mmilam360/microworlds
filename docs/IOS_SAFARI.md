Note: the live demo at https://microworlds.159.195.14.37.sslip.io/ is HTTPS, so no local TLS proxy is needed for an iPhone test.

# iOS Safari

## Camera, microphone, and HTTPS

The product page has no UI or start button and requests sensors automatically. On iOS Safari, browsers require a user gesture to unlock audio (and sometimes microphone capture): the first tap anywhere on the page silently arms the microphone and `AudioContext`. For diagnostics, open the page with `?dev=1` to inspect sensor state, enable camera/microphone manually, and view the event log. Use `?sensors=0` to skip camera and microphone capture, or `?live=0` to skip geolocation and live weather.

Safari requires a secure context for camera and microphone access. Desktop browsers treat `http://localhost:5173` as secure, but plain HTTP at the host computer's LAN address does not count. `serve.mjs` listens only on `127.0.0.1:5173` by default. For local LAN testing on a phone, place a TLS reverse proxy in front of `127.0.0.1:5173` with a trusted certificate.

## Face detection

The app uses the CPU delegate in MediaPipe Tasks Vision and serves the WebAssembly runtime (`vendor/mediapipe/wasm/vision_wasm_internal.*`) and face model (`models/blaze_face_short_range.tflite`) locally. If **Vision AI** shows `unavailable` in `?dev=1`, motion and light detection still work, and presence falls back to motion. If the detector fails to load, check that the server serves `.wasm` with `Content-Type: application/wasm` and that the model URL loads cleanly.

The GPU delegate is not enabled by default because Safari WebGL/WebGPU delegate support varies across iOS versions.

## Blow detection

Blow detection relies on breath noise that browser noise suppression and echo cancellation can filter out. The app requests `noiseSuppression: false`, `echoCancellation: false`, and `autoGainControl: false`, though iOS may only partly honor these flags. In `?dev=1`, watch the **Blow** meter and raise **Blow sensitivity** if needed, or use the manual gust buttons to test the world response separately.

## Service worker and standalone mode

The prototype does not register a service worker or offline cache. If wrapped as a Home Screen web app, test permissions on launch and sensor/wake-lock recovery after backgrounding and reopening.

## Manual QA on an iPhone

Record the iPhone model, iOS version, and any errors shown in `?dev=1`. Automated Chromium harnesses do not cover iOS Safari hardware behavior.

1. Open the HTTPS URL in Safari without query flags. Confirm the Victorian town renders full-bleed with zero DOM overlays or UI chrome.
2. Open with `?dev=1&sensors=0&live=0`. Confirm no permission prompts appear. Trigger a gust, loud noise, heavy thump, and lights off/on from the dev panel, then hide the panel (`Hide`).
3. Open with `?dev=1&live=0`, tap once if needed, and allow camera and microphone permissions. Check the camera preview, **Vision AI** status, presence, and room-light detection (cover the lens or turn off room lights).
4. Blow briefly near the microphone and verify the **Blow** meter rises and triggers a gust in the scene.
5. Open with `?dev=1&sensors=0` (live weather enabled) and test both allowing and denying geolocation (denial falls back to IP location or `Cleveland, OH (default)`).
