# Display deployment direction

## Portable interactive demo (current browser flow)

- Open `/tv` in a separate display browser and `/sensor` on the iPhone. Pair them using the room code or QR link.
- The display runs the simulation and renders the town. The phone processes camera/microphone locally and sends only bounded sensor signals through the relay.
- This is a **browser receiver plus a separate phone sensor**, not AirPlay or screen mirroring. AirPlay support depends on the exact TV/receiver model and has not been verified here.
- Prefer the separate-player setup for demos: the phone may black out its own sensor screen without blacking out the display.
- If demonstrating actual screen mirroring, phone blackout would also black out the mirrored image. Simultaneous iPhone camera/mic capture and mirroring needs physical-device testing; it is not a verified capability of this implementation.

## Permanent frame (deployment recommendation, not new implementation)

Use an always-on HDMI player/mini-PC connected to the frame TV, loading a stable HTTPS world URL in a kiosk browser on startup. Production requirements include auto-start after power loss, reconnect after network/relay failure, saved world state, and eventual attached camera/microphone with local-only processing. These need physical hardware soak testing before any installation is called reliable.

Keep sensor acquisition separate from the simulation/rendering contract. The current phone adapter can later be replaced by local camera/mic acquisition on the player or another hardware-neutral sensor adapter; the world should consume the same ambient signals regardless of input device.

This direction does not authorize hardware purchases, a native-engine/Godot rewrite, or a TV-platform port. Current work remains the all-scenario activity/prop/conservation upgrade.
