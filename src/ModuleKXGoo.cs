using UnityEngine;

namespace KXPropulsion
{
    /// <summary>
    /// Refined Goo does not sit still. On an engine this makes the flow surge, which moves the thrust but not the
    /// efficiency, and keeps it from running in an atmosphere. On anything holding goo it lights the glass, dimly at rest and in step with the engine.
    /// </summary>
    public class ModuleKXGoo : PartModule
    {
        /// <summary>The engine that burns the goo. Leave empty on a tank.</summary>
        [KSPField] public string engineID = "";
        [KSPField] public string resourceName = "KXRefinedGoo";
        /// <summary>The most the thrust strays from its setting, as a share of it.</summary>
        [KSPField] public float surge = 0f;
        /// <summary>Refuses to run anywhere inside an atmosphere, however thin.</summary>
        [KSPField] public bool vacuumOnly = false;
        /// <summary>Colour of the goo behind the glass, for parts of the model whose names start with "Goo".</summary>
        [KSPField] public Vector3 glow = new Vector3(0.35f, 1f, 0.3f);

        static readonly int Emissive = Shader.PropertyToID("_EmissiveColor");

        /// <summary>How far the goo is surging, from -1 to 1. 0 when the engine is off.</summary>
        public float Surge { get; private set; }

        ModuleEngines engine;
        Renderer[] glass = new Renderer[0];
        MaterialPropertyBlock block;
        float seed, light;

        public override void OnStart(StartState state)
        {
            seed = Random.value * 100f;
            block = new MaterialPropertyBlock();
            glass = part.FindModelComponents<Renderer>().FindAll(r => r.name.StartsWith("Goo")).ToArray();
            if (engineID != "") engine = part.FindModulesImplementing<ModuleEngines>().Find(e => e.engineID == engineID);
            if (engineID != "" && engine == null) Debug.LogError("[KXPropulsion] " + part.partInfo.name + " has no engine \"" + engineID + "\" for its goo");
        }

        public void FixedUpdate()
        {
            if (engine == null || !HighLogic.LoadedSceneIsFlight || vessel == null) return;
            if (vacuumOnly && vessel.mainBody.atmosphere && vessel.altitude < vessel.mainBody.atmosphereDepth)
            {
                // No flow at all, so that not even one frame of thrust gets out before the engine stops.
                Surge = 0f;
                engine.multFlow = 0f;
                if (!engine.EngineIgnited) return;
                engine.Shutdown();
                ScreenMessages.PostScreenMessage(KSP.Localization.Localizer.Format("#LOC_KX_goo_air", part.partInfo.title, (vessel.mainBody.atmosphereDepth / 1000).ToString("F0")), 6f, ScreenMessageStyle.UPPER_CENTER);
                return;
            }
            bool burning = engine.EngineIgnited && !engine.flameout && engine.currentThrottle > 0f;
            Surge = burning ? Wobble(Time.time) : 0f;
            // The flow rather than the specific impulse, so that a burn still gives the delta-v KSP promised.
            engine.multFlow = 1f + surge * Surge;
        }

        /// <summary>A slow swell with a quick shiver on top.</summary>
        float Wobble(float t)
        {
            float swell = Mathf.PerlinNoise(t * 0.9f, seed) * 2f - 1f, shiver = Mathf.PerlinNoise(seed, t * 5f) * 2f - 1f;
            return Mathf.Clamp(swell * 0.9f + shiver * 0.5f, -1f, 1f);
        }

        public void LateUpdate()
        {
            if (glass.Length == 0) return;
            float wanted;
            if (engine != null) wanted = 0.4f + (engine.EngineIgnited && !engine.flameout ? engine.currentThrottle * (1f + 0.4f * Surge) : 0f);
            else
            {
                PartResource goo = part.Resources[resourceName];
                wanted = goo != null && goo.maxAmount > 0 ? 0.65f * Mathf.Sqrt((float)(goo.amount / goo.maxAmount)) : 0f;
            }
            wanted *= 0.88f + 0.24f * Mathf.PerlinNoise(Time.time * 0.5f, seed + 7f);
            light = Mathf.Lerp(wanted, light, Mathf.Exp(-6f * Time.deltaTime));
            var color = new Color(glow.x * light, glow.y * light, glow.z * light, 1f);
            foreach (Renderer r in glass)
            {
                if (r == null) continue;
                // KSP keeps its highlighting in the same block, so add to what is there.
                r.GetPropertyBlock(block);
                block.SetColor(Emissive, color);
                r.SetPropertyBlock(block);
            }
        }

        public override string GetInfo()
        {
            string info = vacuumOnly ? KSP.Localization.Localizer.Format("#LOC_KX_goo_vacuum") + "\n" : "";
            return surge > 0f ? info + KSP.Localization.Localizer.Format("#LOC_KX_goo_info", (surge * 100f).ToString("F0")) : info;
        }
    }
}
