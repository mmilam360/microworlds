Note: the hosted demo at https://mmilam360.github.io/microworlds/ is HTTPS, so no TLS proxy is needed for an iPhone test.

# iOS Safari

## Camera, microphone, and HTTPS

Use a direct tap to start sensor capture in iOS Safari. Tapping **Start** supplies the user gesture for `getUserMedia` and requests access to the camera and microphone if selected. The camera request comes first. If audio does not start after the permission prompts, open **Controls** and tap **Enable microphone** directly. Check the event log for errors. **Start without sensors** skips both devices; live weather still has its own checkbox.

Safari requires a secure context for camera and microphone access. Desktop browsers treat `http://localhost:5173` as secure, but plain HTTP at the host computer's LAN address does not count. `serve.mjs` listens only on `127.0.0.1:5173` by default. Run a TLS reverse proxy on the host computer that listens on the LAN and forwards requests to that address. Serve the app at the root of the proxy's HTTPS URL with a certificate the iPhone trusts. On the phone, `localhost` points to the phone, not the host computer.

## Face detection

The app uses the CPU delegate in MediaPipe Tasks Vision and serves the WebAssembly files and face model locally. If **Vision AI** shows `unavailable` in the panel, motion, gestures, and light detection can still work, and presence falls back to motion. If the detector fails to load, check that the proxy serves the WASM files with `Content-Type: application/wasm` and that the model URL loads.

The GPU delegate is not enabled in this build. It depends on Safari's graphics support, so it can initialize or perform differently from the CPU delegate on iOS. If testing GPU, compare startup, face detection, and frame rate on the same iPhone before changing the default.

## Blow detection

Blow detection relies on breath noise that noise suppression and echo cancellation can remove. The app requests `noiseSuppression: false` and `echoCancellation: false`, and also asks to disable automatic gain control. iOS may only partly honor these settings. If the **Blow** meter barely moves, try a short, steady blow near the microphone and raise **Blow sensitivity**. Use **Gust / blow** to check the world response separately from microphone detection.

## Service worker and standalone mode

The prototype does not register a service worker or provide an offline mode. If you add a PWA wrapper, test Home Screen standalone mode separately from a Safari tab, especially permissions on launch and sensor behavior after backgrounding and reopening.

The page relies on Safari's default safe area and does not use `viewport-fit=cover`. It does not add custom safe-area inset padding. If the wrapper opts into edge-to-edge layout, use `env(safe-area-inset-*)` to keep the Start dialog and Controls button clear of the notch and Home indicator. Check both portrait and landscape.

## Manual QA on an iPhone

Record the iPhone model, iOS version, and any errors shown in the event log. The Chromium harnesses do not cover these checks.

1. Run `node serve.mjs` on the host computer and put the TLS proxy in front of it. Connect the iPhone to the same LAN and open the proxy's HTTPS URL in Safari. Confirm the Start screen is visible with no certificate warning.
2. Turn off live weather and tap **Start without sensors**. Check that there is no permission prompt. Tap a character, send it to an open spot, and drag and drop it. Open **Controls**, switch themes, trigger an earthquake, then hide the panel. Check that **Controls** stays reachable when you rotate the phone.
3. Reload, turn off live weather again, and tap **Start** with Camera and Microphone selected. Allow both permissions. Open **Controls** and check the camera preview and **Vision AI** status. Move into and out of view, wave, and switch the room lights off and on. Check for changes in presence, a wave response, and a lighting change. If **Vision AI** is unavailable, record the error and check that motion still works.
4. Blow briefly near the microphone. Watch for the **Blow** meter to rise, a **Blow detected** entry in the event log, and a gust in the scene. If it fails, check for a microphone error, retry from **Enable microphone** if capture did not start, and use **Gust / blow** to confirm that the manual trigger still works.
5. Select **Live** weather and allow location access. Check that the panel shows weather and sunrise and sunset times. Then deny location for the site, reload, and select **Live** again. Check for the **Cleveland, OH (default)** label. Switch to a preset to confirm manual weather still works.
