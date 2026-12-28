# How the plumes work

Each plume is a Waterfall `EFFECTTEMPLATE`: a stack of simple meshes, each with its own shader
settings and a set of modifiers that change those settings during flight.

## Layers

| Template | Layers, from the nozzle outwards |
| :-- | :-- |
| `kx-kerolox-sea-level` | Bell glow, combustion core, sooty film, soot flame, shock diamonds, vacuum fan, ignition flash, soot collar, soot streaks, heat haze, light |
| `kx-hydrolox-vacuum` | Throat glow, barrel shock, main plume, outer veil, hydrogen afterburn, light |
| `kx-methalox-sea-level` | Bell glow, shock cells, diamond cores, violet jet, orange tail, vacuum bell, heat haze, light |
| `kx-solid-booster` | Bell glow, main column, ragged tongues, halo, pressure waves, altitude core, vacuum fan, streamers, heat haze, light. Most are the fallback for the volumetric flame. |

A comment above each `EFFECT` says what it draws.

## Controllers

Modifiers read these controllers, which are defined in each part's `ModuleWaterfallFX`.

| Name | Range | Meaning |
| :-- | :-: | :-- |
| `atmosphereDepth` | 0 to about 1 | Air density. Slightly over 1 on the KSC launch pad and 0 in vacuum. |
| `throttle` | 0 to 1 | Engine throttle, smoothed so the plume builds up and dies away. |
| `random` | −1 to 1 | Fast flicker. |
| `flutter` | 0 to 1 | Slower Perlin noise. |
| `ignition` | 0 to 1 | A 0.9 second pulse when the engine lights. KX-1 only. |

## Using a plume on another engine

Copy the `ModuleWaterfallFX` block from the matching file in `GameData/KXPropulsion/Parts`, then:

1. Set every `engineID` to the ID of the new engine.
2. Set `overrideParentTransform` to its thrust transform.
3. Set `scale` to the new nozzle's exit radius divided by the original's.
4. Set `position` if the thrust transform is not on the nozzle's exit plane. Positive Z points
   along the exhaust.

| Template | Original exit radius |
| :-- | :-: |
| `kx-kerolox-sea-level` | 0.40 m |
| `kx-hydrolox-vacuum` | 0.545 m |
| `kx-methalox-sea-level` | 0.88 m |
| `kx-solid-booster` | 0.40 m |

For example, to fit the kerolox plume to a nozzle with a 0.60 m exit radius:

```cfg
TEMPLATE
{
	templateName = kx-kerolox-sea-level
	overrideParentTransform = thrustTransform
	position = 0,0,0
	rotation = 0,0,0
	scale = 1.5,1.5,1.5
}
```

> [!IMPORTANT]
> Always write out `position`, `rotation` and `scale`. Waterfall treats a missing scale as zero,
> which makes the plume invisible. Keep `version = FixedRampRates` in the module too, or Waterfall
> will rescale the throttle response rates.

## Adding smoke to another engine

Smoke comes from the mod's own plugin, not from Waterfall. Add this module to any part with an
engine:

```cfg
MODULE
{
	name = ModuleKXSmokeTrail
	engineID = MyEngine
	transformName = thrustTransform
	density = 0.1
	white = 0.9
	flameLength = 12
}
```

| Field | Meaning |
| :-- | :-- |
| `engineID` | The engine to follow. Leave it out to use the first one on the part. |
| `transformName` | The transform the exhaust leaves from. |
| `density` | How thick the smoke is. 0 leaves no trail in warm air. |
| `white`, `warm` | How light the smoke is, from 0 (black) to 1 (white), and how brown. |
| `water` | Share of the exhaust that is water, which turns to white ice in cold or thin air. |
| `steam` | How much steam it raises from the launch pad. 1 suits a large booster. |
| `startSize`, `endSize` | Width of a new puff and an old one, in metres. |
| `lifetime` | How long a puff lasts, in seconds. |
| `rate`, `spacing` | Puffs per second when standing still, and metres between puffs in flight. |
| `flameLength` | Length of the flame, in metres. The trail starts at its end. |
| `flameLight` | Colour of the light the flame throws on the smoke: red, green, blue. |
| `flameRadius` | Exit radius of the nozzle, in metres, to draw the flame as a volume too. 0 leaves the flame to Waterfall. |
| `flameReplaces` | Names of the Waterfall effects to hide while the volumetric flame is drawn. |
| `flameEdge`, `flameBody`, `flameHot` | Colours of the volumetric flame in air, from its cool edge to its hottest gas. |
| `flameThinEdge`, `flameThinCore` | Colours of its edge and core in vacuum. |
| `flameHalo` | Colour of the glow in the air around it. |
| `flameLumps` | 0 for a steady flame, 1 for one that comes out in twisting lumps. |
| `speed` | Speed of the smoke as it leaves the flame, in metres per second, at 240 kN per nozzle. It rises and falls with thrust. |
| `groundRange`, `groundSpeed` | Height below which exhaust spreads over the ground, and how fast at 240 kN. |

All engines share 6,000 puffs, so raise `rate` and `lifetime` with care.

## Goo effects

`ModuleKXGoo` works on any engine or tank. It lights parts of the model whose names start with `Goo`.

| Field | Meaning |
| :-- | :-- |
| `engineID` | The engine to affect. Leave it out on a tank, which then glows by how full it is. |
| `surge` | How far the thrust wanders, as a share of it. 0.07 is 7% either way. |
| `vacuumOnly` | `True` to stop the engine from running inside an atmosphere. |
| `glow` | Colour of the goo: red, green, blue. |
| `resourceName` | What the tank holds. |
