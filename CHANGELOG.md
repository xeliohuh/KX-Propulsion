# Changelog

This project follows [Semantic Versioning](https://semver.org) and the
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

## [1.4.1] - 2027-01-01

### Changed

- The Rocket Smoke credit now includes its copyright notice and says that code was adapted.
  The engines, plumes and smoke are the same as in 1.4.0.

## [1.4.0] - 2026-12-28

### Added

- KX-G1 "Mishap", a 2.5 m engine that burns Mystery Goo. It gives 420 kN at 550 s of Isp, but it runs
  hot, its thrust wanders by up to 7%, and it only runs in vacuum.
- Refined Goo, a heavy and expensive fuel, with 1.25 m and 2.5 m tanks that glow until they are empty.
- A Refined Goo recipe for the stock ISRU converters.
- `ModuleKXGoo`, which makes an engine surge, keeps it to vacuum and lights the goo in a part.
- Settings for the colours and lumpiness of a volumetric flame in `ModuleKXSmokeTrail`.

## [1.3.0] - 2026-12-28

The first release of KX Propulsion: four original engines for KSP 1.12, with their own plumes and
volumetric smoke.

- **KX-1 "Ember"**, a sooty 1.25 m kerolox booster engine.
- **KX-2 "Aurora"**, a 1.25 m hydrolox engine for upper stages.
- **KX-3 "Tempest"**, a 2.5 m methalox engine with shock diamonds.
- **KX-B1 "Bonfire"**, a 1.25 m solid booster with a volumetric flame.

Needs [Waterfall](https://github.com/KSPModStewards/Waterfall/releases) 0.11 or later and Module
Manager. To install, copy `KXPropulsion` from the zip's `GameData` into your own `GameData`.

The smoke is based on [Rocket Smoke](https://github.com/IshiakiZ/ksp-rocket-smoke) by Ishiaki
(CC BY 4.0), adapted and changed.

### Changed

- The KX-B1 flame is now volumetric, like the smoke, and opens into a wide bell in vacuum. Where
  volumetric smoke is off, the Waterfall flame is used instead.
- Smoke speed now follows thrust. The KX-B1 blasts smoke out fastest, and light engines push it out
  gently.

## [1.2.0] - 2026-12-28

### Added

- KX-B1 "Bonfire", a 1.25 m solid booster with its own plume.
- Volumetric smoke for every engine: trails, exhaust from the launch pad's flame trench, and pad
  steam. Based on [Rocket Smoke](https://github.com/IshiakiZ/ksp-rocket-smoke) by Ishiaki (CC BY 4.0).
- `settings.cfg`, for turning volumetric smoke off or changing its thickness and resolution.
- `ModuleKXSmokeTrail`, which adds the smoke to any engine.

### Changed

- The KX-1 plume now has soot at the nozzle and streaming off the flame.

The mod now includes a plugin. Existing craft keep working.

## [1.1.0] - 2026-12-28

### Changed

- Rebuilt all three engine models with detailed pumps, plumbing, valves, wiring, fasteners and
  gimbal actuators.
- Gave each engine its own 2048 px texture set with baked shading, worn edges and heat
  discolouration. These replace the shared texture atlas.
- KX-2 now has a carbon nozzle extension bolted below a cooled upper section.

Engine sizes, performance and part names are unchanged, so existing craft keep working.

### Added

- `tools/preview.mjs`, which draws an engine without starting KSP.

## [1.0.0] - 2026-12-28

### Added

- KX-1 "Ember", a 1.25 m kerolox booster engine.
- KX-2 "Aurora", a 1.25 m hydrolox vacuum engine.
- KX-3 "Tempest", a 2.5 m methalox booster engine.
- Three Waterfall plume templates that respond to throttle and air pressure.
- Three plume noise textures, registered with Waterfall's in-game editor.
