<div align="center">

# KX Propulsion

**Five original rocket engines for Kerbal Space Program, with hand-made Waterfall plumes and
volumetric smoke.**

KSP 1.12 · Waterfall 0.11 · MIT licence

![A KX-B1 Bonfire booster lifting off, with white smoke pouring from both sides of the pad](docs/images/kxb1-launch.jpg)

</div>

Each engine burns a different kind of propellant, and its plume is built around how that
propellant looks when it burns. Plumes follow the throttle and the surrounding air pressure, so
they start narrow on the pad and spread out as you climb. The models, textures and plume configs
were all made for this mod.

## Engines

| | KX-1 "Ember" | KX-2 "Aurora" | KX-3 "Tempest" | KX-B1 "Bonfire" | KX-G1 "Mishap" |
| :-- | :-: | :-: | :-: | :-: | :-: |
| | ![KX-1](docs/images/kx1-model.jpg) | ![KX-2](docs/images/kx2-model.jpg) | ![KX-3](docs/images/kx3-model.jpg) | ![KX-B1](docs/images/kxb1-model.jpg) | ![KX-G1](docs/images/kxg1-model.jpg) |
| **Role** | First stage | Upper stage | Heavy first stage | Strap-on booster | Vacuum stage |
| **Modelled on** | Kerolox, gas generator | Hydrolox, expander | Methalox, full-flow staged combustion | Four-segment solid motor | Nothing real |
| **Size** | 1.25 m | 1.25 m | 2.5 m | 1.25 m, 8.4 m tall | 2.5 m |
| **Thrust (vacuum)** | 240 kN | 90 kN | 1,350 kN | 470 kN | 420 kN |
| **Isp (vacuum)** | 310 s | 355 s | 325 s | 215 s | 550 s |
| **Isp (sea level)** | 280 s | 90 s | 298 s | 188 s | Will not run |
| **Mass** | 1.6 t | 0.9 t | 6 t | 2.3 t empty, 12.8 t full | 4.5 t |
| **Gimbal** | 3° | 5° | 4° | 1.5° | 3° |
| **Cost** | 1,400 | 1,150 | 15,000 | 1,450 | 24,000 |
| **Tech node** | General Rocketry | Propulsion Systems | Heavier Rocketry | Advanced Rocketry | Nuclear Propulsion |

The KX-1, KX-2 and KX-3 use stock Liquid Fuel and Oxidizer: the propellant types affect the look,
not the resources. The KX-B1 carries its own 1,400 units of Solid Fuel, and can be stacked or
attached to the side of a rocket.

### Refined Goo

The KX-G1 burns Refined Goo, a fuel that comes with the mod. The KX-GT1 (1.25 m, 115 units) and
KX-GT2 (2.5 m, 900 units) tanks hold it, and their windows go dark as they empty. You can also make it
from Ore in either stock ISRU converter, slowly.

- No stock chemical engine comes close to its 550 s of Isp, but goo is heavy, expensive and needs
  heavier tanks.
- **It only runs in vacuum.** Inside an atmosphere it will not start, and it shuts down if you fly into
  one. Once you are back in space, activate it again.
- The thrust wanders by up to 7%. The fuel flow wanders with it, so your delta-v does not change.
- It runs hot: about 1,300 K by the end of a full KX-GT2.

## Plumes

| | On the pad | In vacuum |
| :-- | :-: | :-: |
| **KX&#8209;1** | ![KX-1 at sea level](docs/images/kx1-night.jpg) | ![KX-1 in vacuum](docs/images/kx1-vacuum.jpg) |
| **KX&#8209;2** | ![KX-2 at sea level](docs/images/kx2-night.jpg) | ![KX-2 in vacuum](docs/images/kx2-vacuum.jpg) |
| **KX&#8209;3** | ![KX-3 at sea level](docs/images/kx3-night.jpg) | ![KX-3 in vacuum](docs/images/kx3-vacuum.jpg) |
| **KX&#8209;B1** | ![KX-B1 at sea level](docs/images/kxb1-night.jpg) | ![KX-B1 in vacuum](docs/images/kxb1-vacuum.jpg) |
| **KX&#8209;G1** | Will not run in air | ![KX-G1 in vacuum](docs/images/kxg1-vacuum.jpg) |

- **KX-1** has a dim, sooty film at the nozzle that burns bright further down, black soot streaming
  off its edges, and a green TEA-TEB flash at ignition.
- **KX-2** is faint and blue in vacuum. At sea level the plume pinches in and turns pink.
- **KX-3** has a clear violet jet with a chain of shock diamonds and a thin orange tail.
- **KX-B1** throws a blinding white-gold column with ragged edges and a warm halo. This flame is a
  real volume, drawn by the mod's own plugin.
- **KX-G1** opens into a huge green bell with violet edges that swells and shivers with the thrust. It
  is a real volume too.

## Smoke

![A KX-1 on the pad, with dark sooty smoke and white steam](docs/images/kx1-launch.jpg)

The smoke is a real volume. It casts shadows, is lit by the sun and the engine flames, and stays
behind in the air as the rocket climbs.

![A KX-B1 high above the coast, trailing a solid column of white smoke](docs/images/kxb1-trail.jpg)

- **KX-1** leaves a dark, sooty trail.
- **KX-B1** leaves a thick white one.
- **KX-2** and **KX-3** burn clean, so they mostly raise steam from the pad.
- On the stock launch pad, exhaust comes out of both ends of the flame trench.
- The more thrust an engine makes, the faster it blows its smoke out.
- Trails turn whiter with ice in cold, thin air, and stop in vacuum.

To change how the smoke is drawn, edit `GameData/KXPropulsion/settings.cfg` and restart KSP. If it
runs slowly, set `shrink = 3`, or `volumetric = False` for lighter, flat smoke and a
Waterfall flame on the KX-B1 and KX-G1. Volumetric smoke
needs Direct3D 11, the default on Windows. Anywhere else, the mod uses the flat smoke by itself.

## Install

1. Install [Waterfall](https://github.com/KSPModStewards/Waterfall/releases) 0.11 or later, along
   with the Module Manager version it needs.
2. Download `KXPropulsion-v1.4.1.zip` from the [releases page](../../releases).
3. Copy the `KXPropulsion` folder from the zip's `GameData` into your own `GameData`.

```text
Kerbal Space Program/
└── GameData/
    ├── KXPropulsion/
    ├── Waterfall/
    └── ModuleManager.x.x.x.dll
```

To remove the mod, delete `GameData/KXPropulsion`. Craft that use its parts will not load
without it.

## Compatibility

- Tested on KSP 1.12 with Waterfall 0.11.0 and Module Manager 4.3.0.
- Works with or without Deferred and Shabby.
- Also tested alongside Scatterer, Parallax Continued and Kopernicus.
- Rocket Smoke is not needed.
- There are no Realism Overhaul or RealFuels configs.

## Editing the plumes

The files in [`GameData/KXPropulsion/Plumes`](GameData/KXPropulsion/Plumes) can be edited by hand.
[docs/plumes.md](docs/plumes.md) explains how they are put together, and how to use a plume or the
smoke on another engine.

To change the models, textures or plugin, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence and credits

KX Propulsion is released under the [MIT licence](LICENSE).

[Waterfall](https://github.com/KSPModStewards/Waterfall) draws the plumes. Engine sounds are played
from your Waterfall and KSP installs, and no files from either are included here.

The smoke is based on [Rocket Smoke](https://github.com/IshiakiZ/ksp-rocket-smoke) by Ishiaki
(copyright © 2026 Ishiaki), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Its code for smoke per propellant, pad
steam, ice in trails and flame trenches was adapted and changed for this mod. The smoke simulation
and renderer here are new.
