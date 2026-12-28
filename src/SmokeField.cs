using System.Collections.Generic;
using UnityEngine;

namespace KXPropulsion
{
    /// <summary>One ball of smoke. The layout matches the Puff struct in KXSmoke.shader.</summary>
    public struct PuffShape
    {
        public Vector3 position;
        public float radius;
        /// <summary>How much light a metre of it takes away, how white and how brown it is, and how much it glows.</summary>
        public float density, white, warm, heat;
        public Vector3 seed;
        public float spare;
        public const int Stride = 48;
    }

    /// <summary>What an engine asks for when it makes a puff.</summary>
    public struct NewPuff
    {
        public Vector3 position, velocity;
        public float startRadius, endRadius, lifetime, density, white, warm, heat, rise, floor;
    }

    /// <summary>Colours of a flame drawn as a volume. They may go past 1, because the flame is a light.</summary>
    public class FlameLook
    {
        /// <summary>Cool outer gas, the body and the hottest gas; then the edge and the core in vacuum; then the glow around it.</summary>
        public Vector3 edge, body, hot, thinEdge, thinCore, halo;
        /// <summary>0 for a steady jet, 1 for one that comes out in twisting lumps.</summary>
        public float lumps;
    }

    /// <summary>
    /// All the smoke in the scene. Puffs live in "smoke space", which is fixed to the planet, so a trail
    /// stays where it was made while KSP moves the world around the vessel.
    /// </summary>
    [KSPAddon(KSPAddon.Startup.Flight, false)]
    public class SmokeField : MonoBehaviour
    {
        const int MaxPuffs = 6000;
        // Moving the origin by whole steps keeps the shader's repeating noise in place.
        const float OriginStep = 1024f;

        struct Motion
        {
            public Vector3 velocity;
            public float age, lifetime, startRadius, endRadius, density, heat, rise, floor;
        }

        public static SmokeField Instance { get; private set; }

        /// <summary>How many puffs may still be made this second before the oldest have gone.</summary>
        public float Room { get { return Mathf.Clamp01((MaxPuffs - Count) / (0.25f * MaxPuffs)); } }
        public int Count { get; private set; }
        public PuffShape[] Shapes { get; private set; }
        public CelestialBody Body { get; private set; }
        public Vector3d Origin { get; private set; }
        public Quaternion Rotation { get; private set; }
        /// <summary>How far the origin has moved in all. Add it to a position to remember that position across moves.</summary>
        public Vector3 Moved { get; private set; }
        /// <summary>The flames burning this frame.</summary>
        public readonly List<Flame> Flames = new List<Flame>();
        public bool Volumetric { get { return volume != null; } }

        public struct Flame
        {
            public Transform nozzle;
            public Vector3 color;
            /// <summary>Length until it hits something, and how far its light carries.</summary>
            public float length, size;
            /// <summary>For flames drawn as a volume: exit radius, or 0, free length, 0 to 1 as the air thins, and throttle.</summary>
            public float radius, fullLength, thin, power;
            public FlameLook look;
        }

        Motion[] motions;
        int flameFrame;
        double latitude, longitude, altitude;
        SmokeVolume volume;
        SmokeSprites sprites;

        void Awake()
        {
            Instance = this;
            Shapes = new PuffShape[MaxPuffs];
            motions = new Motion[MaxPuffs];
            volume = SmokeVolume.Create(this);
            if (volume == null) sprites = new SmokeSprites(transform, MaxPuffs);
        }

        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            if (volume != null) volume.Dispose();
        }

        /// <summary>Find where smoke space is this frame.</summary>
        public void Pin()
        {
            if (Body == null) return;
            Origin = Body.GetWorldSurfacePosition(latitude, longitude, altitude);
            Rotation = Body.bodyTransform.rotation;
        }

        public Vector3 ToSmoke(Vector3d world)
        {
            return Quaternion.Inverse(Rotation) * (Vector3)(world - Origin);
        }

        public Vector3 DirectionToSmoke(Vector3 world)
        {
            return Quaternion.Inverse(Rotation) * world;
        }

        /// <summary>Make sure smoke space belongs to this planet and is near this point.</summary>
        public void Reach(CelestialBody body, Vector3d world)
        {
            if (Body != body)
            {
                Count = 0;
                Body = body;
                Settle(world);
                return;
            }
            Pin();
            Vector3 away = ToSmoke(world);
            if (away.sqrMagnitude < 4f * OriginStep * OriginStep) return;
            var shift = new Vector3(Mathf.Round(away.x / OriginStep), Mathf.Round(away.y / OriginStep), Mathf.Round(away.z / OriginStep)) * OriginStep;
            Settle(Origin + (Vector3d)(Rotation * shift));
            Moved += shift;
            for (int k = 0; k < Count; k++)
            {
                Shapes[k].position -= shift;
                // Floors are heights above the origin along "up", which has moved.
                motions[k].floor = float.NegativeInfinity;
            }
        }

        void Settle(Vector3d world)
        {
            Body.GetLatLonAlt(world, out latitude, out longitude, out altitude);
            Pin();
        }

        public void Add(Flame flame)
        {
            ForgetOldFlames();
            Flames.Add(flame);
        }

        /// <summary>Flames are told afresh every frame, in no fixed order with this object's own update.</summary>
        public void ForgetOldFlames()
        {
            if (flameFrame == Time.frameCount) return;
            flameFrame = Time.frameCount;
            Flames.Clear();
        }

        public void Add(NewPuff p)
        {
            if (Count >= MaxPuffs) return;
            int k = Count++;
            Shapes[k] = new PuffShape
            {
                position = p.position, radius = p.startRadius, white = p.white, warm = p.warm,
                seed = new Vector3(Random.value, Random.value, Random.value),
            };
            motions[k] = new Motion
            {
                velocity = p.velocity, lifetime = p.lifetime, startRadius = p.startRadius, endRadius = p.endRadius,
                density = p.density, heat = p.heat, rise = p.rise, floor = p.floor,
            };
        }

        void LateUpdate()
        {
            if (Body == null) return;
            // On-rails time warp skips the frames that would have moved the smoke along.
            bool rails = TimeWarp.WarpMode == TimeWarp.Modes.HIGH && TimeWarp.CurrentRateIndex > 0;
            if (rails || FlightGlobals.currentMainBody != Body) Count = 0;
            Pin();
            if (Count > 0 && Time.deltaTime > 0f) Move(Mathf.Min(Time.deltaTime, 0.1f));
            if (sprites != null) sprites.Draw(this);
        }

        void Move(float dt)
        {
            Vector3 up = Up;
            Vector3 east = Vector3.Cross(DirectionToSmoke(Body.bodyTransform.up), up).normalized;
            float time = Time.time;
            int kept = 0;
            for (int k = 0; k < Count; k++)
            {
                Motion m = motions[k];
                PuffShape s = Shapes[k];
                m.age += dt;
                if (m.age >= m.lifetime) continue;
                float x = m.age / m.lifetime;

                // Puffs shoot out, stall as they mix with the air, then rise, drift and roll.
                float height = Vector3.Dot(s.position, up) + (float)altitude;
                Vector3 air = east * Mathf.Min(1.5f + height * 0.002f, 7f) + up * (m.rise * (1f - x));
                Vector3 q = s.position * 0.045f + s.seed * 2f;
                air += new Vector3(Mathf.Sin(q.y * 1.7f + time * 0.21f) + Mathf.Sin(q.z * 2.9f), Mathf.Sin(q.z * 1.9f + time * 0.17f) + Mathf.Sin(q.x * 3.1f),
                    Mathf.Sin(q.x * 1.8f + time * 0.23f) + Mathf.Sin(q.y * 2.7f)) * 0.7f;
                m.velocity = Vector3.Lerp(air, m.velocity, Mathf.Exp(-1.7f * dt));
                s.position += m.velocity * dt;

                float grown = (1f - Mathf.Exp(-8f * x)) / 0.9997f;
                s.radius = Mathf.Lerp(m.startRadius, m.endRadius, grown);
                float low = m.floor + s.radius * 0.45f - Vector3.Dot(s.position, up);
                if (low > 0f) s.position += up * low;

                float fade = Mathf.Min(m.age / 0.035f, 1f) * (1f - Mathf.SmoothStep(0f, 1f, (x - 0.3f) / 0.7f));
                s.density = m.density * fade * Mathf.Min(m.endRadius / s.radius, 3f);
                s.heat = m.heat * Mathf.Exp(-m.age * 6f);
                motions[kept] = m;
                Shapes[kept++] = s;
            }
            Count = kept;
        }

        public Vector3 Up
        {
            get { return DirectionToSmoke((Vector3)(Origin - Body.position).normalized); }
        }
    }
}
