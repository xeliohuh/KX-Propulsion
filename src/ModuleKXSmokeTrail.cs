using System.Collections.Generic;
using UnityEngine;

namespace KXPropulsion
{
    /// <summary>
    /// Makes smoke for an engine: a trail behind it, steam where it boils the launch pad's water, and ice
    /// high up. How fuels, pads and cold air change the smoke is adapted from Rocket Smoke by Ishiaki
    /// (CC BY 4.0, https://github.com/IshiakiZ/ksp-rocket-smoke), with changes. See README.md.
    /// </summary>
    public class ModuleKXSmokeTrail : PartModule
    {
        const int SceneryLayer = 1 << 15;

        /// <summary>The engine to follow. Leave empty for the first one on the part.</summary>
        [KSPField] public string engineID = "";
        [KSPField] public string transformName = "thrustTransform";

        /// <summary>Share of light a metre of settled smoke takes away. 0 leaves no trail in warm air.</summary>
        [KSPField] public float density = 0.1f;
        /// <summary>How light the smoke is, from black to white, and how brown.</summary>
        [KSPField] public float white = 0.9f;
        [KSPField] public float warm = 0.05f;
        /// <summary>Share of the exhaust that is water, which turns to white ice in cold or thin air.</summary>
        [KSPField] public float water = 0.35f;
        /// <summary>Steam boiled off the launch pad. 1 suits a large booster.</summary>
        [KSPField] public float steam = 1f;

        /// <summary>Diameter of a new puff and of an old one, in metres.</summary>
        [KSPField] public float startSize = 3f;
        [KSPField] public float endSize = 14f;
        [KSPField] public float lifetime = 14f;
        /// <summary>Puffs per second when standing still, and metres between puffs in flight.</summary>
        [KSPField] public float rate = 60f;
        [KSPField] public float spacing = 2f;

        /// <summary>Length of the flame, in metres. The trail begins at its end.</summary>
        [KSPField] public float flameLength = 12f;
        /// <summary>Light the flame throws on the smoke, red, green and blue.</summary>
        [KSPField] public Vector3 flameLight = new Vector3(1f, 0.5f, 0.2f);
        /// <summary>Radius of the nozzle exit, to draw the flame itself as a volume. 0 leaves it to Waterfall.</summary>
        [KSPField] public float flameRadius = 0f;
        /// <summary>Colours of the volumetric flame: its edge, body and hottest gas, then its edge and core in vacuum.</summary>
        [KSPField] public Vector3 flameEdge = new Vector3(0.95f, 0.3f, 0.05f);
        [KSPField] public Vector3 flameBody = new Vector3(1.6f, 1f, 0.42f);
        [KSPField] public Vector3 flameHot = new Vector3(2.6f, 2.3f, 1.7f);
        [KSPField] public Vector3 flameThinEdge = new Vector3(0.95f, 0.6f, 0.4f);
        [KSPField] public Vector3 flameThinCore = new Vector3(1.9f, 1.6f, 1.2f);
        [KSPField] public Vector3 flameHalo = new Vector3(1f, 0.55f, 0.2f);
        /// <summary>0 for a steady flame, 1 for one that comes out in twisting lumps.</summary>
        [KSPField] public float flameLumps = 0f;
        /// <summary>Waterfall effects that the volumetric flame stands in for.</summary>
        [KSPField] public string flameReplaces = "";
        /// <summary>Speed of the smoke for a nozzle giving 240 kN. More thrust blows it out faster, less more gently.</summary>
        [KSPField] public float speed = 40f;
        /// <summary>Height below which exhaust spreads over the ground, and how fast at 240 kN.</summary>
        [KSPField] public float groundRange = 45f;
        [KSPField] public float groundSpeed = 45f;

        static readonly List<ModuleKXSmokeTrail> burning = new List<ModuleKXSmokeTrail>();

        ModuleEngines engine;
        ModuleKXGoo goo;
        FlameLook look;
        Transform[] nozzles;
        // Where each trail had got to, with the field's own moves added in.
        Vector3[] last;
        bool hasLast, replaced;
        CelestialBody lastBody;
        float owedTrail, owedSteam;

        // Openings of the launch pad's flame trench, if the exhaust is hitting one.
        Collider trenchChecked;
        Transform pad;
        bool trench;
        Vector3 localA, localB;

        public override void OnStart(StartState state)
        {
            if (!HighLogic.LoadedSceneIsFlight) return;
            foreach (ModuleEngines candidate in part.FindModulesImplementing<ModuleEngines>())
                if (engine == null && (engineID == "" || candidate.engineID == engineID)) engine = candidate;
            goo = part.FindModuleImplementing<ModuleKXGoo>();
            look = new FlameLook { edge = flameEdge, body = flameBody, hot = flameHot, thinEdge = flameThinEdge, thinCore = flameThinCore, halo = flameHalo, lumps = flameLumps };
            nozzles = part.FindModelTransforms(transformName);
            last = new Vector3[nozzles.Length];
            if (engine == null || nozzles.Length == 0)
            {
                Debug.LogError("[KXPropulsion] " + part.partInfo.name + " has no engine \"" + engineID + "\" or transform \"" + transformName + "\" for its smoke");
                engine = null;
                return;
            }
            // KSP's flat ground haze would lie in the middle of ours.
            foreach (ModuleSurfaceFX dust in part.FindModulesImplementing<ModuleSurfaceFX>()) dust.fxMax = 0f;
        }

        public void OnDestroy()
        {
            burning.Remove(this);
        }

        public void LateUpdate()
        {
            SmokeField field = SmokeField.Instance;
            if (engine == null || field == null || vessel == null) return;
            float power = engine.EngineIgnited && !engine.flameout && !vessel.packed ? Mathf.Clamp01(engine.finalThrust / engine.maxThrust * 1.1f) : 0f;
            if (power > 0.02f) Burn(field, power);
            bool on = power > 0.02f && vessel.mainBody.atmosphere;
            if (on != burning.Contains(this))
            {
                if (on) burning.Add(this); else burning.Remove(this);
            }
            if (!on || Time.deltaTime <= 0f) { if (!on) hasLast = false; return; }

            double height = vessel.mainBody.GetAltitude(nozzles[0].position);
            float pressure = (float)FlightGlobals.getStaticPressure(height, vessel.mainBody);
            // Nothing holds smoke together in air this thin.
            float held = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.05f, 1.5f, pressure));
            if (held <= 0f) { hasLast = false; return; }

            field.Reach(vessel.mainBody, nozzles[0].position);
            if (field.Body != lastBody) { hasLast = false; lastBody = field.Body; }
            float share = Share();

            // Cold air freezes the water in the exhaust, and so does the sudden spread into thin air.
            float kelvin = (float)FlightGlobals.getExternalTemperature(height, vessel.mainBody);
            float ice = water * Mathf.Max(Mathf.Clamp01((248f - kelvin) / 20f), Mathf.InverseLerp(2f, 0.3f, pressure));
            var look = new NewPuff
            {
                density = Mathf.Lerp(density, Mathf.Max(density, 0.05f * water * (1f + 2.5f * ice)), ice) * held * Settings.Amount * Mathf.Lerp(0.4f, 1f, power),
                white = Mathf.Lerp(white, 0.96f, ice), warm = warm * (1f - ice), lifetime = lifetime * (1f + 0.5f * ice), floor = float.NegativeInfinity,
            };
            // Puffs spread further where less air holds them back.
            float thin = 1f + 1.2f * (1f - Mathf.Sqrt(Mathf.Clamp01(pressure / 101.3f)));

            for (int k = 0; k < nozzles.Length; k++) Smoke(field, k, power, share, thin, look);
            hasLast = true;
        }

        /// <summary>Clusters share one budget, so nine engines do not cost nine times as much.</summary>
        float Share()
        {
            int neighbours = 0;
            foreach (ModuleKXSmokeTrail other in burning) if (other.vessel == vessel) neighbours += other.nozzles.Length;
            return 1f / Mathf.Sqrt(Mathf.Max(1, neighbours));
        }

        /// <summary>Reports the flames for this frame. Unlike smoke, they burn in vacuum and show while paused.</summary>
        void Burn(SmokeField field, float power)
        {
            field.Reach(vessel.mainBody, nozzles[0].position);
            bool volumetric = flameRadius > 0f && field.Volumetric;
            if (volumetric && !replaced) Replace();
            float pressure = (float)FlightGlobals.getStaticPressure(vessel.mainBody.GetAltitude(nozzles[0].position), vessel.mainBody);
            float thin = 1f - Mathf.Sqrt(Mathf.Clamp01(pressure / 101.3f));
            // The flame swells and shrinks with the thrust when goo is burning, and lumpy flames reach further in vacuum.
            float surge = goo != null ? goo.Surge : 0f, share = Share();
            float flame = FlameLength(power) * (1f + 0.3f * surge) * (1f + flameLumps * thin);
            power *= 1f + 0.35f * surge;
            foreach (Transform nozzle in nozzles)
            {
                RaycastHit hit;
                bool grounded = Physics.Raycast(nozzle.position, nozzle.forward, out hit, flame, SceneryLayer, QueryTriggerInteraction.Ignore);
                field.Add(new SmokeField.Flame
                {
                    nozzle = nozzle, length = grounded ? hit.distance : flame, size = Mathf.Max(2f, flame * 0.22f), color = flameLight * (power * share),
                    radius = volumetric ? flameRadius : 0f, fullLength = flame, thin = thin, power = power, look = look,
                });
            }
        }

        float FlameLength(float power) { return flameLength * Mathf.Lerp(0.3f, 1f, power); }

        /// <summary>Switches off the Waterfall effects that would be drawn on top of the volumetric flame.</summary>
        void Replace()
        {
            replaced = true;
            foreach (string effect in flameReplaces.Split(new[] { ',', ' ' }, System.StringSplitOptions.RemoveEmptyEntries))
                foreach (Transform t in part.GetComponentsInChildren<Transform>(true))
                    if (t.name.StartsWith("Waterfall_FX_") && ("_" + t.name + "_").Contains("_" + effect + "_")) t.gameObject.SetActive(false);
        }

        void Smoke(SmokeField field, int k, float power, float share, float thin, NewPuff look)
        {
            Vector3 nozzle = nozzles[k].position, along = nozzles[k].forward, up = (nozzle - (Vector3)vessel.mainBody.position).normalized;
            Vector3 down = field.DirectionToSmoke(along), high = field.DirectionToSmoke(up);

            RaycastHit hit;
            bool grounded = Physics.Raycast(nozzle, along, out hit, Mathf.Max(groundRange, 70f), SceneryLayer, QueryTriggerInteraction.Ignore);
            float reach = grounded ? hit.distance : float.PositiveInfinity;
            float flame = FlameLength(power), push = Mathf.Clamp(Mathf.Pow(engine.finalThrust / nozzles.Length / 240f, 0.6f), 0.35f, 2.2f);

            Vector3 tail = field.ToSmoke(nozzle + along * Mathf.Min(flame * 0.72f, reach)), from = hasLast ? last[k] - field.Moved : tail;
            float travelled = Vector3.Distance(from, tail);
            // A jump this large is a teleport, not flight.
            if (travelled > 2000f) { from = tail; travelled = 0f; }
            last[k] = tail + field.Moved;

            // The higher the vessel, the more of its smoke stays in the air as a trail.
            float landed = reach < groundRange ? 1f - Mathf.Pow(Mathf.InverseLerp(flame, groundRange, reach), 2f) : 0f;
            float force = Mathf.Clamp01(1f - 0.5f * reach / groundRange) * groundSpeed * push;
            if (grounded) FindTrench(hit, up);
            float floor = grounded ? Vector3.Dot(field.ToSmoke(hit.point), high) - (pad != null ? 6f : 0f) : float.NegativeInfinity;

            if (look.density > 0.0005f)
            {
                float wanted = Mathf.Max(rate * Time.deltaTime, travelled / (spacing * thin)) * share * field.Room;
                owedTrail = Mathf.Min(owedTrail + wanted, 60f);
                int count = (int)owedTrail;
                owedTrail -= count;
                // Where puffs end up far apart, make each one big enough to reach the next.
                float stretch = Mathf.Clamp(travelled / Mathf.Max(wanted, 0.01f) * 2f / startSize, 1f, 2.2f);
                for (int n = 0; n < count; n++)
                {
                    float vary = Random.Range(0.75f, 1.25f);
                    NewPuff p = look;
                    p.startRadius = startSize * 0.5f * stretch;
                    p.endRadius = endSize * 0.5f * vary * thin;
                    p.lifetime *= vary;
                    p.rise = 1.5f;
                    p.heat = 0.35f * power;
                    if (Random.value < landed) Spread(field, hit, up, force, floor, ref p);
                    else
                    {
                        p.position = Vector3.Lerp(tail, from, (n + Random.value) / count) + Random.insideUnitSphere * startSize * 0.3f;
                        p.velocity = (down + Random.insideUnitSphere * 0.09f) * speed * push * Random.Range(0.85f, 1.15f);
                        p.floor = floor;
                    }
                    field.Add(p);
                }
            }

            // Pads are flooded at lift-off, and the flame boils the water into white billows. Less of
            // the jet reaches the water as the rocket climbs.
            float boil = pad != null && reach < 70f ? steam * power * (1f - Mathf.SmoothStep(0f, 1f, (reach - 25f) / 45f)) : 0f;
            if (boil <= 0.02f) return;
            owedSteam = Mathf.Min(owedSteam + 95f * Mathf.Sqrt(boil) * share * field.Room * Time.deltaTime, 40f);
            for (; owedSteam >= 1f; owedSteam--)
            {
                float vary = Random.Range(0.75f, 1.3f), size = Mathf.Lerp(0.6f, 1f, Mathf.Clamp01(boil));
                var p = new NewPuff
                {
                    density = 0.075f * Settings.Amount * Mathf.Lerp(0.6f, 1f, Mathf.Clamp01(boil)), white = 0.97f, warm = 0f,
                    startRadius = 2.2f * size, endRadius = 11f * vary * size, lifetime = 20f * vary, rise = 3.2f,
                };
                Spread(field, hit, up, Mathf.Max(force, 20f), floor, ref p);
                field.Add(p);
            }
        }

        /// <summary>Send a puff out of the flame trench, or along the ground where there is none.</summary>
        void Spread(SmokeField field, RaycastHit hit, Vector3 up, float force, float floor, ref NewPuff p)
        {
            Vector3 position, velocity;
            if (trench && Random.value < 0.985f)
            {
                Vector3 a = pad.TransformPoint(localA), b = pad.TransformPoint(localB);
                bool first = Random.value < 0.5f;
                Vector3 outward = (first ? a - b : b - a).normalized;
                position = (first ? a : b) + outward * Random.Range(-1f, 2f) + Random.insideUnitSphere * 1.2f;
                velocity = (outward + Random.insideUnitSphere * 0.26f + up * 0.12f) * force * Random.Range(0.35f, 1.25f);
            }
            else
            {
                Vector3 flat = Vector3.ProjectOnPlane(Random.onUnitSphere, hit.normal).normalized;
                position = hit.point + hit.normal * p.startRadius * 0.6f + flat * p.startRadius;
                velocity = (flat * Random.Range(0.15f, 0.8f) + hit.normal * Random.Range(0.02f, 0.14f)) * force * (trench ? 0.35f : 0.8f);
                if (trench) { p.endRadius *= 0.55f; p.lifetime *= 0.45f; }
            }
            p.position = field.ToSmoke(position);
            p.velocity = field.DirectionToSmoke(velocity);
            p.floor = floor;
        }

        /// <summary>
        /// KSC's launch pad has a flame trench that opens on its north and south sides. Look for the
        /// openings from outside; pads without them, such as the first career pad, are left alone.
        /// </summary>
        void FindTrench(RaycastHit hit, Vector3 up)
        {
            if (hit.collider == trenchChecked) return;
            trenchChecked = hit.collider;
            trench = false;
            pad = hit.collider.transform;
            while (pad != null && pad.name != "LaunchPad") pad = pad.parent;
            if (pad == null) return;
            Vector3 axis = Vector3.ProjectOnPlane(pad.right, up).normalized;
            Vector3 middle = pad.position + Vector3.Project(hit.point - pad.position, up) - up * 2.5f;
            RaycastHit a, b;
            if (!Physics.Raycast(middle + axis * 45f, -axis, out a, 40f, SceneryLayer, QueryTriggerInteraction.Ignore) || !a.collider.transform.IsChildOf(pad)) return;
            if (!Physics.Raycast(middle - axis * 45f, axis, out b, 40f, SceneryLayer, QueryTriggerInteraction.Ignore) || !b.collider.transform.IsChildOf(pad)) return;
            localA = pad.InverseTransformPoint(a.point);
            localB = pad.InverseTransformPoint(b.point);
            trench = true;
        }
    }
}
