using UnityEngine;

namespace KXPropulsion
{
    /// <summary>The same smoke as flat pictures, for graphics cards that cannot draw the volume.</summary>
    public class SmokeSprites
    {
        const string Picture = "KXPropulsion/FX/kx-smoke";

        readonly ParticleSystem system;
        readonly ParticleSystem.Particle[] particles;

        public SmokeSprites(Transform parent, int most)
        {
            Shader shader = Shader.Find("KSP/Particles/Alpha Blended") ?? Shader.Find("Legacy Shaders/Particles/Alpha Blended");
            Texture2D image = GameDatabase.Instance.GetTexture(Picture, false);
            if (shader == null || image == null)
            {
                Debug.LogError("[KXPropulsion] Smoke is off: cannot find " + (image == null ? "texture " + Picture : "the particle shader"));
                return;
            }
            var host = new GameObject("KXSmokeSprites") { layer = 1 };
            host.transform.SetParent(parent, false);
            system = host.AddComponent<ParticleSystem>();
            system.Stop();
            var main = system.main;
            main.playOnAwake = false;
            main.maxParticles = most;
            main.simulationSpace = ParticleSystemSimulationSpace.Local;
            var emission = system.emission;
            emission.enabled = false;
            var shape = system.shape;
            shape.enabled = false;
            // The picture holds four different puffs.
            var sheet = system.textureSheetAnimation;
            sheet.enabled = true;
            sheet.numTilesX = 2;
            sheet.numTilesY = 2;
            sheet.frameOverTime = new ParticleSystem.MinMaxCurve(0f);
            sheet.startFrame = new ParticleSystem.MinMaxCurve(0f, 0.999f);

            var material = new Material(shader) { mainTexture = image };
            if (material.HasProperty("_TintColor")) material.SetColor("_TintColor", new Color(0.5f, 0.5f, 0.5f, 0.5f));
            if (material.HasProperty("_InvFade")) material.SetFloat("_InvFade", 0.4f);
            var view = host.GetComponent<ParticleSystemRenderer>();
            view.sharedMaterial = material;
            view.sortMode = ParticleSystemSortMode.Distance;
            view.maxParticleSize = 4f;
            view.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            view.receiveShadows = false;
            particles = new ParticleSystem.Particle[most];
        }

        public void Draw(SmokeField field)
        {
            if (system == null) return;
            Camera camera = FlightCamera.fetch != null ? FlightCamera.fetch.mainCamera : null;
            if (camera == null) return;
            Transform host = system.transform;
            host.position = field.Origin;
            host.rotation = field.Rotation;

            Vector3 up = field.Up;
            Vector3 sun = (Vector3)(Planetarium.fetch.Sun.position - field.Origin).normalized;
            float height = Vector3.Dot(field.DirectionToSmoke(sun), up);
            float day = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(-0.12f, 0.22f, height));
            float low = 1f - Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0f, 0.35f, height));
            Color sunny = Color.Lerp(new Color(0.045f, 0.05f, 0.065f), Color.Lerp(Color.white, new Color(1f, 0.87f, 0.74f), low), day);
            // The puffs are painted lit from above, so turn that side towards the sun on screen.
            float angle = Mathf.Atan2(Vector3.Dot(sun, camera.transform.right), Vector3.Dot(sun, camera.transform.up)) * Mathf.Rad2Deg;
            for (int k = 0; k < field.Count; k++)
            {
                PuffShape s = field.Shapes[k];
                Color c = sunny * s.white * Color.Lerp(Color.white, new Color(1f, 0.86f, 0.66f), s.warm) + new Color(1f, 0.42f, 0.12f) * s.heat;
                c.a = 1f - Mathf.Exp(-s.density * s.radius);
                particles[k] = new ParticleSystem.Particle
                {
                    position = s.position, startColor = c, startSize = s.radius * 2.3f, rotation = angle + s.seed.x * 70f - 35f,
                    randomSeed = (uint)(s.seed.y * 1e6f) + 1, startLifetime = 1000f, remainingLifetime = 999f,
                };
            }
            system.SetParticles(particles, field.Count);
        }
    }
}
