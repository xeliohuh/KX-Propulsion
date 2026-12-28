// Volumetric engine smoke. Puffs are drawn into nested 3D density grids, the grids are lit, and the
// result is ray-marched. Every pass draws without meshes; see SmokeVolume.cs for the order.
Shader "Hidden/KXPropulsion/Smoke"
{
    Properties { _KXNoise ("Noise", 3D) = "" {} }
    SubShader
    {
        Cull Off ZWrite Off ZTest Always

        CGINCLUDE
        #pragma target 5.0
        #pragma only_renderers d3d11
        #include "UnityCG.cginc"

        #define LEVELS 5
        #define CELLS 128.0       // cells along each side of a level
        #define FLAMES 32
        #define LIGHTS 8          // flames that light the smoke

        float4 _KXLevel[LEVELS];  // corner in smoke space, cell size
        Texture3D<float4> _KXDensity;
        Texture3D<float2> _KXLight;
        Texture3D<float> _KXFilled;
        Texture3D<float4> _KXNoise;
        SamplerState sampler_KXDensity, sampler_KXLight, sampler_KXNoise;
        float3 _KXSun, _KXUp;     // directions in smoke space

        // The levels sit one behind another in a single texture.
        float3 Atlas(float3 cell, float level, float cells)
        {
            cell = clamp(cell, 0.5, cells - 0.5);
            return float3(cell.xy / cells, (cell.z + level * cells) / (cells * LEVELS));
        }

        // The finest level holding a point, or -1.
        int LevelAt(float3 p, int first, float margin)
        {
            for (int l = first; l < LEVELS; l++)
            {
                float3 c = (p - _KXLevel[l].xyz) / _KXLevel[l].w;
                if (all(c > margin) && all(c < CELLS - margin)) return l;
            }
            return -1;
        }

        float4 Density(float3 p, int l)
        {
            return _KXDensity.SampleLevel(sampler_KXDensity, Atlas((p - _KXLevel[l].xyz) / _KXLevel[l].w, l, CELLS), 0);
        }

        struct Screen { float4 pos : SV_Position; float2 uv : TEXCOORD0; };
        Screen VertScreen(uint id : SV_VertexID)
        {
            Screen o;
            o.uv = float2((id << 1) & 2, id & 2);
            o.pos = float4(o.uv * 2 - 1, 0.5, 1);
            return o;
        }

        // One triangle per slice of a 3D target.
        struct Slice { float4 pos : SV_Position; nointerpolation uint slice : SV_RenderTargetArrayIndex; };
        struct Seed { uint slice : TEXCOORD0; uint id : TEXCOORD1; };
        Seed VertSlice(uint id : SV_VertexID, uint slice : SV_InstanceID) { Seed s; s.slice = slice; s.id = id; return s; }
        [maxvertexcount(3)]
        void GeomSlice(triangle Seed t[3], inout TriangleStream<Slice> stream)
        {
            for (int k = 0; k < 3; k++)
            {
                Slice o;
                o.pos = float4(float2((k << 1) & 2, k & 2) * 2 - 1, 0.5, 1);
                o.slice = t[0].slice;
                stream.Append(o);
            }
        }
        ENDCG

        Pass // 0: puffs into the density grid
        {
            Blend One One
            CGPROGRAM
            #pragma vertex Vert
            #pragma geometry Geom
            #pragma fragment Frag

            struct Puff { float3 pos; float radius; float density, white, warm, heat; float3 seed; float spare; };
            StructuredBuffer<Puff> _KXPuffs;

            struct Point { float3 cell : TEXCOORD0; float radius : TEXCOORD1; float4 amount : TEXCOORD2; float3 seed : TEXCOORD3; uint level : TEXCOORD4; };
            struct Corner { float4 pos : SV_Position; float3 local : TEXCOORD0; nointerpolation float4 amount : TEXCOORD1; nointerpolation float4 seed : TEXCOORD2; nointerpolation uint slice : SV_RenderTargetArrayIndex; };

            Point Vert(uint id : SV_VertexID, uint level : SV_InstanceID)
            {
                Puff p = _KXPuffs[id];
                Point o;
                float size = _KXLevel[level].w;
                o.cell = (p.pos - _KXLevel[level].xyz) / size;
                // Puffs smaller than the grid can show are widened and thinned to match.
                o.radius = max(p.radius / size, 1.3);
                float thin = p.radius / size / o.radius;
                o.amount = p.density * thin * thin * float4(1, p.white, p.heat, p.warm);
                o.seed = p.seed;
                o.level = level;
                return o;
            }

            [instance(32)]
            [maxvertexcount(16)]
            void Geom(point Point t[1], uint part : SV_GSInstanceID, inout TriangleStream<Corner> stream)
            {
                Point p = t[0];
                if (any(p.cell + p.radius < 0) || any(p.cell - p.radius > CELLS)) return;
                int first = max(0, (int)ceil(p.cell.z - p.radius - 0.5)), last = min((int)CELLS - 1, (int)floor(p.cell.z + p.radius - 0.5));
                for (int k = 0; k < 4; k++)
                {
                    int z = first + part * 4 + k;
                    if (z > last) return;
                    float dz = (z + 0.5 - p.cell.z) / p.radius, across = sqrt(saturate(1 - dz * dz)) + 0.5 / p.radius;
                    for (int c = 0; c < 4; c++)
                    {
                        float2 xy = float2(c & 1, c >> 1) * 2 - 1;
                        Corner o;
                        o.local = float3(xy * across, dz);
                        float2 cell = p.cell.xy + o.local.xy * p.radius;
                        o.pos = float4(cell.x / CELLS * 2 - 1, 1 - cell.y / CELLS * 2, 0.5, 1);
                        o.amount = p.amount;
                        o.seed = float4(p.seed, max(0, log2(64 * 0.42 / p.radius)));
                        o.slice = z + p.level * (uint)CELLS;
                        stream.Append(o);
                    }
                    stream.RestartStrip();
                }
            }

            float4 Frag(Corner i) : SV_Target
            {
                float r = length(i.local);
                // Each puff carries its own billows with it, so they travel instead of swimming.
                float n = _KXNoise.SampleLevel(sampler_KXNoise, i.local * 0.42 + i.seed.xyz, i.seed.w).r;
                return i.amount * smoothstep(0.0, 0.2, 1 - r * 0.95 - n * 0.8);
            }
            ENDCG
        }

        Pass // 1: how much smoke stands between each cell and the sun, and the sky
        {
            CGPROGRAM
            #pragma vertex VertSlice
            #pragma geometry GeomSlice
            #pragma fragment Frag

            float Through(float3 p, float3 dir, int l, int steps, float grow)
            {
                float step = _KXLevel[l].w * 1.6, t = step * 0.6, sum = 0;
                for (int k = 0; k < steps; k++)
                {
                    float3 q = p + dir * t;
                    int at = LevelAt(q, l, 1);
                    if (at < 0) break;
                    sum += Density(q, at).r * step;
                    step *= grow;
                    t += step;
                }
                return sum;
            }

            float2 Frag(Slice i) : SV_Target
            {
                int l = i.slice / (uint)(CELLS / 2);
                float3 cell = float3(i.pos.xy, i.slice % (uint)(CELLS / 2) + 0.5) * 2;
                float3 p = _KXLevel[l].xyz + cell * _KXLevel[l].w;
                return float2(Through(p, _KXSun, l, 18, 1.22), Through(p, _KXUp, l, 7, 1.6));
            }
            ENDCG
        }

        Pass // 2: which blocks of 8 cells hold anything, so empty air is skipped
        {
            CGPROGRAM
            #pragma vertex VertSlice
            #pragma geometry GeomSlice
            #pragma fragment Frag
            float Frag(Slice i) : SV_Target
            {
                uint side = CELLS / 8, l = i.slice / side;
                int3 corner = int3(i.pos.xy, i.slice % side) * 8;
                float most = 0;
                [loop] for (int z = 0; z < 6; z++) [loop] for (int y = 0; y < 6; y++) [loop] for (int x = 0; x < 6; x++)
                {
                    float3 c = corner - 1.0 + float3(x, y, z) * 2;
                    most = max(most, _KXDensity.SampleLevel(sampler_KXDensity, Atlas(c, l, CELLS), 0).r);
                }
                return most;
            }
            ENDCG
        }

        Pass // 3: the march, split into smoke behind the flame and smoke in front of it
        {
            CGPROGRAM
            #pragma vertex VertScreen
            #pragma fragment Frag

            sampler2D_float _CameraDepthTexture;
            float3 _KXEye, _KXRight, _KXTop, _KXForward;    // of the camera, in smoke space
            float3 _KXSunColor, _KXSkyColor, _KXGroundColor;
            float4 _KXPlanet;                               // centre in smoke space, radius
            float4 _KXFlameAt[FLAMES], _KXFlameAlong[FLAMES], _KXFlameColor[FLAMES];
            float4 _KXFire[FLAMES];     // exit radius (0 for none), length, thinness of the air, power
            float4 _KXFireSide[FLAMES]; // a direction across the nozzle
            float4 _KXFireEdge[FLAMES]; // colour of the cool edge, and how lumpy the jet is
            float4 _KXFireBody[FLAMES], _KXFireHot[FLAMES], _KXFireThinEdge[FLAMES], _KXFireThinCore[FLAMES], _KXFireHalo[FLAMES];
            int _KXFlames;
            float _KXTime;
            float4 _KXPictureSize;      // width, height, and their inverses

            struct Two { float4 back : SV_Target0; float4 front : SV_Target1; };

            // Sunlight at a height: still lit up there after the ground has gone dark.
            float3 Sunlight(float3 p)
            {
                float3 v = p - _KXPlanet.xyz;
                float high = length(v), rise = dot(v / high, _KXSun);
                float dip = sqrt(saturate(1 - pow(_KXPlanet.w / max(high, _KXPlanet.w), 2)));
                rise += dip;
                float3 low = lerp(float3(1, 0.42, 0.2), float3(1, 0.93, 0.84), smoothstep(0, 0.22, rise));
                return _KXSunColor * lerp(low, 1, smoothstep(0.12, 0.45, rise)) * smoothstep(-0.05, 0.1, rise);
            }

            float3 Flamelight(float3 p, float thick)
            {
                float3 sum = 0;
                for (int k = 0; k < min(_KXFlames, LIGHTS); k++)
                {
                    float3 to = p - _KXFlameAt[k].xyz;
                    float along = clamp(dot(to, _KXFlameAlong[k].xyz), 0, _KXFlameAlong[k].w);
                    float away = length(to - _KXFlameAlong[k].xyz * along), size = _KXFlameAt[k].w;
                    // Light that has bounced through the cloud carries on past where the direct light stops.
                    float direct = exp(-min(thick * 0.35, 0.12) * away) / (1 + pow(away / size, 2));
                    float bounced = 0.16 * exp(-min(thick * 0.06, 0.012) * away) / (1 + pow(away / (size * 4), 2));
                    sum += _KXFlameColor[k].rgb * (direct + bounced);
                }
                return sum;
            }

            float FireSlope(float thin) { return lerp(0.1, 1.1, thin * thin * thin); }
            float FireWidth(int k, float s) { return _KXFire[k].x + s * FireSlope(_KXFire[k].z); }

            // Burning gas at a point: glow and thickness per metre.
            float4 Fire(int k, float3 p)
            {
                float3 rel = p - _KXFlameAt[k].xyz, u = _KXFlameAlong[k].xyz, side = _KXFireSide[k].xyz;
                float exit = _KXFire[k].x, reach = _KXFire[k].y, thin = _KXFire[k].z;
                float s = dot(rel, u);
                if (s < 0 || s > reach) return 0;
                float3 across = rel - u * s;
                float wide = FireWidth(k, s), off = length(across), e = off / wide;
                if (e > 1.4) return 0;

                // Eddies ride down the jet and grow with it, so measure in widths rather than metres.
                float2 xy = float2(dot(across, side), dot(across, cross(u, side))) / wide;
                float flow = log(wide / exit) / FireSlope(thin), lumps = _KXFireEdge[k].w;
                if (lumps > 0)
                {
                    // Twist the eddies round the axis, and let fat and thin stretches ride down the jet.
                    float2 turn;
                    sincos(lumps * (flow * 1.6 - _KXTime * 2.2), turn.x, turn.y);
                    xy = float2(xy.x * turn.y - xy.y * turn.x, xy.x * turn.x + xy.y * turn.y);
                    float swell = _KXNoise.SampleLevel(sampler_KXNoise, float3(0.31, 0.77, s / (exit * 34) - _KXTime * 0.9 + k * 0.23), 0).r - 0.5;
                    e /= 1 + lumps * swell * 0.9 * saturate(s / (exit * 4));
                    if (e > 1.4) return 0;
                }
                float big = _KXNoise.SampleLevel(sampler_KXNoise, float3(xy * 0.2, flow * 0.1 - _KXTime * 2.1) + k * 0.17, 0).r;
                float small = _KXNoise.SampleLevel(sampler_KXNoise, float3(xy * 0.55, flow * 0.3 - _KXTime * 5.3) + 0.37 + k * 0.29, 0).g;
                float n = big * 0.6 + small * 0.4 - 0.5;

                float edge = e + n * lerp(0.15, 1.5, saturate(s / (exit * 25))) * (1 - 0.6 * thin), tip = s / reach + n * 0.5;
                float body = lerp(1 - smoothstep(0.55, 1, edge), exp(-3.5 * e * e) * saturate(1 + n * 1.5) * saturate((1.4 - e) * 4), thin);
                body *= 1 - smoothstep(0.5, 1, tip);
                float core = exp(-off * off / pow(exit * (0.7 + 0.05 * s / exit + 0.2 * thin * s / exit), 2)) * exp(-s / lerp(exit * 30, min(exit * 16, reach * 0.19), thin)) * (1 - smoothstep(0.6, 1, s / reach) * thin);
                float thick = _KXFire[k].w * (body * 6 / wide * pow(exit / wide, thin) + core * thin * 0.48 / exit) * saturate(1 + lumps * thin * n * 3);

                float heat = saturate(1.5 - 0.8 * edge - 0.5 * tip + n * 0.5 + core * 0.3 - lumps * (0.08 + 0.62 * e * e));
                float3 glow = heat < 0.5 ? lerp(_KXFireEdge[k].rgb, _KXFireBody[k].rgb, heat * 2) : lerp(_KXFireBody[k].rgb, _KXFireHot[k].rgb, heat * 2 - 1);
                glow = lerp(glow, lerp(_KXFireThinEdge[k].rgb, _KXFireThinCore[k].rgb, saturate(core + lumps * (exp(-7 * e * e) + n * 0.5))), thin);
                return float4(glow * thick, thick);
            }

            // Metres from a point to the fire's surface, or a fraction of its width inside.
            float FireStep(int k, float3 p)
            {
                float3 rel = p - _KXFlameAt[k].xyz;
                float s = clamp(dot(rel, _KXFlameAlong[k].xyz), 0, _KXFire[k].y), wide = FireWidth(k, s);
                return max(wide * 0.15, (length(rel - _KXFlameAlong[k].xyz * s) - wide * 1.4) * 0.65);
            }

            // Every fire along a ray, as light and what is left of the light behind. Distances are in metres.
            float4 Fires(float3 dir, float far, float jitter)
            {
                float3 light = 0, halo = 0;
                float clear = 1, from = 1e9, to = 0;
                uint hit = 0;
                for (int k = 0; k < _KXFlames; k++)
                {
                    if (_KXFire[k].x <= 0) continue;
                    float3 a = _KXEye - _KXFlameAt[k].xyz, u = _KXFlameAlong[k].xyz;
                    float du = dot(dir, u), au = dot(a, u), reach = _KXFire[k].y;
                    float3 dl = dir - u * du, al = a - u * au;
                    float A = max(dot(dl, dl), 1e-7), B = dot(al, dl), widest = 1.4 * FireWidth(k, reach);

                    // Light scattered by the air around the fire.
                    float s = clamp(au - du * B / A, 0, _KXFlameAlong[k].w), t = max(dot(u * s - a, dir), 0);
                    float gap = length(a + dir * t - u * s), wide = FireWidth(k, s);
                    if (t < far) halo += _KXFireHalo[k].rgb * (0.3 * exp(-pow(gap / (wide * 1.5 + 0.3), 2)) * (1 - smoothstep(0.3, 1, s / reach)) * (1 - _KXFire[k].z) * _KXFire[k].w);

                    float D = B * B - A * (dot(al, al) - widest * widest);
                    if (D <= 0) continue;
                    float root = sqrt(D), inv = 1 / (abs(du) < 1e-5 ? 1e-5 : du), s0 = -au * inv, s1 = (reach - au) * inv;
                    float t0 = max(max((-B - root) / A, min(s0, s1)), 0.05), t1 = min(min((-B + root) / A, max(s0, s1)), far);
                    if (t1 <= t0) continue;
                    hit |= 1u << k; from = min(from, t0); to = max(to, t1);
                }
                [loop] for (int n = 0; n < 96 && from < to && hit != 0; n++)
                {
                    float3 p = _KXEye + dir * from;
                    float step = 1e9;
                    for (int j = 0; j < _KXFlames; j++) if (hit >> j & 1) step = min(step, FireStep(j, p));
                    p += dir * step * jitter;
                    float4 sum = 0;
                    for (int m = 0; m < _KXFlames; m++) if (hit >> m & 1) sum += Fire(m, p);
                    if (sum.a > 1e-5)
                    {
                        float gone = 1 - exp(-sum.a * min(step, to - from));
                        light += clear * gone * sum.rgb / sum.a;
                        clear *= 1 - gone;
                        if (clear < 0.01) break;
                    }
                    from += step;
                }
                return float4(light + clear * halo, clear);
            }

            Two Frag(Screen i)
            {
                Two o;
                float2 uv = i.pos.xy * _KXPictureSize.zw;
                float2 ndc = uv * 2 - 1;
                float raw = SAMPLE_DEPTH_TEXTURE_LOD(_CameraDepthTexture, float4(uv, 0, 0));
                bool sky = raw <= 0;
                float far = sky ? 1e6 : LinearEyeDepth(raw);
                float3 ray = _KXForward + _KXRight * ndc.x + _KXTop * ndc.y;
                float stretch = length(ray);
                float3 dir = ray / stretch;

                // Where along this ray the nearest flame is.
                float split = 0, nearest = 1e9;
                for (int f = 0; f < _KXFlames; f++)
                {
                    float3 a = _KXFlameAt[f].xyz - _KXEye, u = _KXFlameAlong[f].xyz;
                    float b = dot(dir, u), d = dot(dir, a), e = dot(u, a);
                    float s = clamp((b * d - e) / max(1 - b * b, 1e-4), 0, _KXFlameAlong[f].w);
                    float t = max(dot(a + u * s, dir), 0);
                    float gap = length(a + u * s - dir * t);
                    if (gap < nearest) { nearest = gap; split = t / stretch; }
                }

                float jitter = frac(52.9829189 * frac(dot(i.pos.xy, float2(0.06711056, 0.00583715))));
                float3 low = _KXLevel[LEVELS - 1].xyz + _KXLevel[LEVELS - 1].w, high = low + (CELLS - 2) * _KXLevel[LEVELS - 1].w;
                float3 t0 = (low - _KXEye) / ray, t1 = (high - _KXEye) / ray, tn = min(t0, t1), tx = max(t0, t1);
                float t = max(max(tn.x, max(tn.y, tn.z)), 0.3), end = min(min(tx.x, min(tx.y, tx.z)), far);

                float cosine = dot(dir, _KXSun);
                float phase = 0.62 + 0.38 * cosine * cosine + 0.9 * pow(saturate(cosine), 12);
                float3 light = 0;
                float clear = 1;
                bool passed = split <= t;
                o.front = float4(0, 0, 0, 1);

                [loop] for (int n = 0; n < 320 && t < end; n++)
                {
                    if (!passed && t >= split) { o.front = float4(light, clear); light = 0; clear = 1; passed = true; }
                    float3 p = _KXEye + ray * t;
                    int l = LevelAt(p, 0, 1.5 + 5 * jitter);
                    if (l < 0) l = LEVELS - 1;
                    float size = _KXLevel[l].w;
                    float3 cell = (p - _KXLevel[l].xyz) / size;
                    int3 block = clamp((int3)(cell / 8), 0, CELLS / 8 - 1);
                    if (_KXFilled.Load(int4(block + int3(0, 0, l * CELLS / 8), 0)) < 1e-5)
                    {
                        // Step to the far side of the empty block.
                        float3 wall = (_KXLevel[l].xyz + (block + (ray > 0)) * 8 * size - p) / ray;
                        t += max(min(wall.x, min(wall.y, wall.z)), 0) + size * (0.05 + 0.3 * jitter) / stretch;
                        continue;
                    }
                    float step = max(size * 0.85, t * 0.004);
                    p = _KXEye + ray * (t + step * jitter / stretch);
                    float4 d = Density(p, l);
                    if (d.r > 1e-5)
                    {
                        float white = d.g / d.r, heat = d.b / d.r, warm = d.a / d.r;
                        // Fine detail that the grid is too coarse to hold, strongest at the thin edges.
                        float2 fine = _KXNoise.SampleLevel(sampler_KXNoise, p / (size * 11), 0).rg;
                        float wear = (fine.x * 0.65 + fine.y * 0.35) * exp(-d.r * size * 1.1);
                        float sigma = d.r * saturate(1.3 - wear * 2.1) * saturate(t * stretch / 3);
                        float gone = 1 - exp(-sigma * step);
                        float2 od = _KXLight.SampleLevel(sampler_KXLight, Atlas((p - _KXLevel[l].xyz) / size * 0.5, l, CELLS / 2), 0);
                        // Light scattered many times gets further than light scattered once.
                        float sunny = 0.42 * exp(-od.x * 0.45) + 0.36 * exp(-od.x * 0.09) + 0.22 * exp(-od.x * 0.018);
                        float open = 0.35 + 0.65 * exp(-od.y * 0.06);
                        float3 albedo = white * lerp(1, float3(1.08, 0.86, 0.66), warm);
                        float3 lit = Sunlight(p) * sunny * phase + lerp(_KXGroundColor, _KXSkyColor, open) + Flamelight(p, d.r);
                        light += clear * gone * (albedo * lit + heat * float3(1, 0.5, 0.18));
                        clear *= 1 - gone;
                        if (clear < 0.012) { clear = 0; if (passed) break; else { t = split; continue; } }
                    }
                    t += step / stretch;
                }
                if (!passed) { o.front = float4(light, clear); light = 0; clear = 1; }
                float4 fire = Fires(dir, far * stretch, jitter);
                o.front = float4(o.front.rgb + o.front.a * fire.rgb, o.front.a * fire.a);

                // The shadow the smoke throws on whatever stands behind it.
                if (!sky)
                {
                    float3 p = _KXEye + ray * far;
                    int l = LevelAt(p, 0, 2);
                    if (l >= 0)
                    {
                        float od = _KXLight.SampleLevel(sampler_KXLight, Atlas((p - _KXLevel[l].xyz) / _KXLevel[l].w * 0.5, l, CELLS / 2), 0).x;
                        clear *= lerp(1, 0.62 + 0.38 * exp(-od * 0.5), saturate(dot(_KXSunColor, 0.33)) * saturate(dot(_KXSun, _KXUp) * 6));
                    }
                }
                o.back = float4(light, clear);
                return o;
            }
            ENDCG
        }
    }
}
