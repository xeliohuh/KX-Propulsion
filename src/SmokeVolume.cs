using System.IO;
using UnityEngine;
using UnityEngine.Rendering;

namespace KXPropulsion
{
    /// <summary>
    /// Draws the smoke as a true volume. Each frame the puffs are written into five nested density grids
    /// around the camera, sunlight is traced through them, and the result is ray-marched at half size.
    /// </summary>
    public class SmokeVolume
    {
        const int Levels = 5, Cells = 128, MaxFlames = 32, BehindQueue = 2999;
        const float FinestCell = 0.7f, Step = 2.4f;

        static AssetBundle bundle;
        static Shader shader, pictureShader;
        static Texture3D noise;

        readonly SmokeField field;
        readonly Material material, behindMaterial, frontMaterial;
        readonly Mesh screen;
        readonly ComputeBuffer puffs;
        readonly RenderTexture density, light, filled;
        readonly CommandBuffer fill = new CommandBuffer { name = "KX smoke grids" };
        readonly CommandBuffer march = new CommandBuffer { name = "KX smoke march" };
        readonly CommandBuffer front = new CommandBuffer { name = "KX smoke in front of flames" };
        readonly Vector4[] levels = new Vector4[Levels];
        readonly Vector4[] flameAt = new Vector4[MaxFlames], flameAlong = new Vector4[MaxFlames], flameColor = new Vector4[MaxFlames];
        readonly Vector4[] fire = new Vector4[MaxFlames], fireSide = new Vector4[MaxFlames];
        readonly Vector4[] fireEdge = new Vector4[MaxFlames], fireBody = new Vector4[MaxFlames], fireHot = new Vector4[MaxFlames];
        readonly Vector4[] fireThinEdge = new Vector4[MaxFlames], fireThinCore = new Vector4[MaxFlames], fireHalo = new Vector4[MaxFlames];
        Camera attached;

        // Kept between the two camera events: temporary textures do not survive from one to the other.
        RenderTexture behindPicture, frontPicture;

        static readonly int Picture = Shader.PropertyToID("_KXPicture");

        /// <summary>Null where the graphics card or driver cannot do this; the caller then draws sprites.</summary>
        public static SmokeVolume Create(SmokeField field)
        {
            string why = null;
            if (!Settings.Volumetric) why = "it is switched off in settings.cfg";
            else if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Direct3D11 || SystemInfo.graphicsShaderLevel < 50) why = "it needs Direct3D 11";
            else if (!SystemInfo.supports3DRenderTextures || !SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGBHalf)) why = "this graphics card cannot draw into 3D textures";
            else if (!Load()) why = "FX/kx-smoke.bundle could not be read";
            if (why != null)
            {
                Debug.Log("[KXPropulsion] Volumetric smoke is off because " + why + ". Drawing sprites instead.");
                return null;
            }
            return new SmokeVolume(field);
        }

        static bool Load()
        {
            if (shader != null && pictureShader != null && noise != null) return shader.isSupported;
            string path = Path.Combine(KSPUtil.ApplicationRootPath, "GameData/KXPropulsion/FX/kx-smoke.bundle");
            if (!File.Exists(path)) return false;
            if (bundle == null) bundle = AssetBundle.LoadFromFile(path);
            if (bundle == null) return false;
            shader = bundle.LoadAsset<Shader>("Assets/KXSmoke.shader");
            pictureShader = bundle.LoadAsset<Shader>("Assets/KXSmokePicture.shader");
            noise = bundle.LoadAsset<Texture3D>("Assets/KXNoise.asset");
            return shader != null && pictureShader != null && noise != null && shader.isSupported;
        }

        SmokeVolume(SmokeField field)
        {
            this.field = field;
            material = new Material(shader);
            // After Scatterer has painted its air over the scene, before Waterfall's flames.
            behindMaterial = new Material(pictureShader) { renderQueue = BehindQueue };
            frontMaterial = new Material(pictureShader);
            screen = new Mesh { vertices = new Vector3[3], triangles = new[] { 0, 1, 2 }, bounds = new Bounds(Vector3.zero, Vector3.one * 1e6f) };
            puffs = new ComputeBuffer(field.Shapes.Length, PuffShape.Stride);
            density = Grid(Cells, RenderTextureFormat.ARGBHalf);
            light = Grid(Cells / 2, RenderTextureFormat.RGHalf);
            filled = Grid(Cells / 8, RenderTextureFormat.RHalf);
            material.SetBuffer("_KXPuffs", puffs);
            material.SetTexture("_KXNoise", noise);
            material.SetTexture("_KXDensity", density);
            material.SetTexture("_KXLight", light);
            material.SetTexture("_KXFilled", filled);
            Camera.onPreCull += Prepare;
        }

        static RenderTexture Grid(int side, RenderTextureFormat format)
        {
            var grid = new RenderTexture(side, side, 0, format, RenderTextureReadWrite.Linear)
            {
                dimension = TextureDimension.Tex3D, volumeDepth = side * Levels, filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp, useMipMap = false,
            };
            grid.Create();
            return grid;
        }

        public void Dispose()
        {
            Camera.onPreCull -= Prepare;
            Attach(null);
            puffs.Release();
            density.Release();
            light.Release();
            filled.Release();
            if (behindPicture != null) behindPicture.Release();
            if (frontPicture != null) frontPicture.Release();
            Object.Destroy(material);
            Object.Destroy(behindMaterial);
            Object.Destroy(frontMaterial);
            Object.Destroy(screen);
            fill.Release();
            march.Release();
            front.Release();
        }

        void Attach(Camera camera)
        {
            if (attached == camera) return;
            if (attached != null)
            {
                attached.RemoveCommandBuffer(CameraEvent.BeforeForwardAlpha, march);
                attached.RemoveCommandBuffer(CameraEvent.AfterForwardAlpha, front);
            }
            attached = camera;
            if (attached == null) return;
            attached.depthTextureMode |= DepthTextureMode.Depth;
            attached.AddCommandBuffer(CameraEvent.BeforeForwardAlpha, march);
            attached.AddCommandBuffer(CameraEvent.AfterForwardAlpha, front);
        }

        void Prepare(Camera camera)
        {
            FlightCamera flight = FlightCamera.fetch;
            if (flight == null || camera != flight.mainCamera) return;
            field.ForgetOldFlames();
            if ((field.Count == 0 && field.Flames.Count == 0) || field.Body == null || MapView.MapIsEnabled) { Attach(null); return; }
            Attach(camera);
            field.Pin();

            Transform eye = camera.transform;
            Vector3 at = field.ToSmoke(eye.position), forward = field.DirectionToSmoke(eye.forward);
            float cell = FinestCell;
            for (int l = 0; l < Levels; l++, cell *= Step)
            {
                // Each level reaches further ahead of the camera than behind it, and moves by whole
                // cells of the light grid so that nothing shimmers.
                float side = cell * Cells, snap = cell * 2f;
                Vector3 corner = at + forward * (side * 0.33f) - Vector3.one * (side * 0.5f);
                levels[l] = new Vector4(Mathf.Floor(corner.x / snap) * snap, Mathf.Floor(corner.y / snap) * snap, Mathf.Floor(corner.z / snap) * snap, cell);
            }
            material.SetVectorArray("_KXLevel", levels);

            Vector3 centre = field.ToSmoke(field.Body.position), up = (at - centre).normalized;
            Vector3 sun = field.DirectionToSmoke((Vector3)(Planetarium.fetch.Sun.position - (Vector3d)eye.position).normalized);
            material.SetVector("_KXSun", sun);
            material.SetVector("_KXUp", up);
            material.SetVector("_KXPlanet", new Vector4(centre.x, centre.y, centre.z, (float)field.Body.Radius));
            float day = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(-0.12f, 0.25f, Vector3.Dot(sun, up)));
            material.SetVector("_KXSunColor", new Vector3(0.92f, 0.9f, 0.86f));
            material.SetVector("_KXSkyColor", Vector3.Lerp(new Vector3(0.014f, 0.017f, 0.026f), new Vector3(0.4f, 0.44f, 0.5f), day));
            material.SetVector("_KXGroundColor", Vector3.Lerp(new Vector3(0.006f, 0.007f, 0.01f), new Vector3(0.27f, 0.275f, 0.27f), day));

            // Fires first, so that none goes missing from an enormous cluster.
            if (field.Flames.Count > MaxFlames) field.Flames.Sort((a, b) => b.radius.CompareTo(a.radius));
            int flames = Mathf.Min(field.Flames.Count, MaxFlames);
            for (int k = 0; k < flames; k++)
            {
                SmokeField.Flame f = field.Flames[k];
                // Placed as late as possible: the vessel moves further in a frame than its nozzle is wide.
                Vector3 position = field.ToSmoke(f.nozzle.position), direction = field.DirectionToSmoke(f.nozzle.forward);
                flameAt[k] = new Vector4(position.x, position.y, position.z, f.size);
                flameAlong[k] = new Vector4(direction.x, direction.y, direction.z, f.length);
                fire[k] = new Vector4(f.radius, f.fullLength, f.thin, f.power);
                fireSide[k] = field.DirectionToSmoke(f.nozzle.right);
                flameColor[k] = f.color * Mathf.Lerp(2f, 0.9f, day);
                FlameLook look = f.look;
                fireEdge[k] = new Vector4(look.edge.x, look.edge.y, look.edge.z, look.lumps);
                fireBody[k] = look.body;
                fireHot[k] = look.hot;
                fireThinEdge[k] = look.thinEdge;
                fireThinCore[k] = look.thinCore;
                fireHalo[k] = look.halo;
            }
            material.SetInt("_KXFlames", flames);
            material.SetVectorArray("_KXFlameAt", flameAt);
            material.SetVectorArray("_KXFlameAlong", flameAlong);
            material.SetVectorArray("_KXFlameColor", flameColor);
            material.SetVectorArray("_KXFire", fire);
            material.SetVectorArray("_KXFireSide", fireSide);
            material.SetVectorArray("_KXFireEdge", fireEdge);
            material.SetVectorArray("_KXFireBody", fireBody);
            material.SetVectorArray("_KXFireHot", fireHot);
            material.SetVectorArray("_KXFireThinEdge", fireThinEdge);
            material.SetVectorArray("_KXFireThinCore", fireThinCore);
            material.SetVectorArray("_KXFireHalo", fireHalo);
            material.SetFloat("_KXTime", Time.time % 1000f);

            float tall = Mathf.Tan(camera.fieldOfView * 0.5f * Mathf.Deg2Rad);
            material.SetVector("_KXEye", at);
            material.SetVector("_KXForward", forward);
            material.SetVector("_KXRight", field.DirectionToSmoke(eye.right) * (tall * camera.aspect));
            material.SetVector("_KXTop", field.DirectionToSmoke(eye.up) * tall);
            int width = Mathf.Max(1, camera.pixelWidth / Settings.Shrink), height = Mathf.Max(1, camera.pixelHeight / Settings.Shrink);
            var size = new Vector4(width, height, 1f / width, 1f / height);
            material.SetVector("_KXPictureSize", size);

            puffs.SetData(field.Shapes, 0, 0, field.Count);
            fill.Clear();
            Target(fill, density);
            fill.ClearRenderTarget(false, true, Color.clear);
            if (field.Count > 0) fill.DrawProcedural(Matrix4x4.identity, material, 0, MeshTopology.Points, field.Count, Levels);
            Target(fill, light);
            fill.DrawProcedural(Matrix4x4.identity, material, 1, MeshTopology.Triangles, 3, Cells / 2 * Levels);
            Target(fill, filled);
            fill.DrawProcedural(Matrix4x4.identity, material, 2, MeshTopology.Triangles, 3, Cells / 8 * Levels);
            Graphics.ExecuteCommandBuffer(fill);

            march.Clear();
            Size(ref behindPicture, width, height);
            Size(ref frontPicture, width, height);
            march.SetRenderTarget(new RenderTargetIdentifier[] { behindPicture, frontPicture }, behindPicture);
            march.DrawProcedural(Matrix4x4.identity, material, 3, MeshTopology.Triangles, 3);
            march.SetRenderTarget(BuiltinRenderTextureType.CameraTarget);

            behindMaterial.SetTexture(Picture, behindPicture);
            behindMaterial.SetVector("_KXPictureSize", size);
            Graphics.DrawMesh(screen, Matrix4x4.Translate(eye.position + eye.forward * 10f), behindMaterial, 0, camera, 0, null, false, false, false);

            frontMaterial.SetTexture(Picture, frontPicture);
            frontMaterial.SetVector("_KXPictureSize", size);
            front.Clear();
            // Setting the target again also tells the shader which way up it is.
            front.SetRenderTarget(BuiltinRenderTextureType.CameraTarget);
            front.DrawProcedural(Matrix4x4.identity, frontMaterial, 0, MeshTopology.Triangles, 3);
        }

        static void Size(ref RenderTexture picture, int width, int height)
        {
            if (picture != null && picture.width == width && picture.height == height) return;
            if (picture != null) picture.Release();
            picture = new RenderTexture(width, height, 0, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear) { filterMode = FilterMode.Bilinear };
            picture.Create();
        }

        static void Target(CommandBuffer buffer, RenderTexture grid)
        {
            buffer.SetRenderTarget(grid, 0, CubemapFace.Unknown, -1);
        }
    }
}
