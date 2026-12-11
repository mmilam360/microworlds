# TV resolution (milestone 2, lane B)

- `?tier=tv` / Fire TV UA: scene rendered natively at 1080p (postMaxDim 1920, 2x MSAA, one bloom blur pass, 12 DOF taps), 1080 plates 1:1.
- `?tier=tvlite` (alias `?tier=low`): explicit lower-GPU fallback = the previous c114008 look (1280x720 scene buffer, no MSAA). Never selected automatically; the in-app adapt() only steps post effects down, never resolution.
- Villager outline hull is now opaque (the old 0.88/0.68-opacity hull let the background show through every silhouette).
- Not verified on physical hardware: GPU frame time on the Hisense Fire TV (Playwright uses SwiftShader).
