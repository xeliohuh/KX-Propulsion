using System.IO;
using UnityEditor;
using UnityEngine;

/// <summary>Bakes the noise and packs it with the shader. Run by tools/build-shaders.ps1.</summary>
public static class BuildSmokeBundle
{
    const int Size = 64;

    public static void Build()
    {
        string output = null;
        string[] args = System.Environment.GetCommandLineArgs();
        for (int k = 0; k < args.Length - 1; k++) if (args[k] == "-bundleOutput") output = args[k + 1];

        var noise = new Texture3D(Size, Size, Size, TextureFormat.RG16, true) { wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear };
        var pixels = new Color[Size * Size * Size];
        for (int z = 0; z < Size; z++) for (int y = 0; y < Size; y++) for (int x = 0; x < Size; x++)
        {
            Vector3 p = new Vector3(x + 0.5f, y + 0.5f, z + 0.5f) / Size;
            float billow = 0.55f * Worley(p, 4, 1) + 0.29f * Worley(p, 8, 2) + 0.16f * Worley(p, 16, 3);
            float fine = 0.6f * Worley(p, 9, 4) + 0.4f * Worley(p, 18, 5);
            pixels[x + Size * (y + Size * z)] = new Color(Mathf.Clamp01(billow * 1.25f - 0.08f), Mathf.Clamp01(fine * 1.25f - 0.08f), 0f);
        }
        noise.SetPixels(pixels);
        noise.Apply(true);
        AssetDatabase.CreateAsset(noise, "Assets/KXNoise.asset");
        AssetDatabase.SaveAssets();

        Directory.CreateDirectory(output);
        var bundle = new AssetBundleBuild { assetBundleName = "kx-smoke.bundle", assetNames = new[] { "Assets/KXSmoke.shader", "Assets/KXSmokePicture.shader", "Assets/KXNoise.asset" } };
        foreach (string shader in new[] { "KXSmoke", "KXSmokePicture" })
            if (ShaderUtil.ShaderHasError(AssetDatabase.LoadAssetAtPath<Shader>("Assets/" + shader + ".shader"))) { EditorApplication.Exit(2); return; }
        var made = BuildPipeline.BuildAssetBundles(output, new[] { bundle }, BuildAssetBundleOptions.ForceRebuildAssetBundle, BuildTarget.StandaloneWindows64);
        EditorApplication.Exit(made == null ? 1 : 0);
    }

    /// <summary>Distance to the nearest of a set of scattered points, repeating at the edges.</summary>
    static float Worley(Vector3 p, int cells, int seed)
    {
        p *= cells;
        int cx = Mathf.FloorToInt(p.x), cy = Mathf.FloorToInt(p.y), cz = Mathf.FloorToInt(p.z);
        float best = 9f;
        for (int z = cz - 1; z <= cz + 1; z++) for (int y = cy - 1; y <= cy + 1; y++) for (int x = cx - 1; x <= cx + 1; x++)
        {
            uint h = Hash((uint)((x + cells) % cells), (uint)((y + cells) % cells), (uint)((z + cells) % cells), (uint)seed);
            var at = new Vector3(x + (h & 1023) / 1023f, y + ((h >> 10) & 1023) / 1023f, z + ((h >> 20) & 1023) / 1023f);
            best = Mathf.Min(best, (at - p).sqrMagnitude);
        }
        return Mathf.Clamp01(Mathf.Sqrt(best));
    }

    static uint Hash(uint x, uint y, uint z, uint seed)
    {
        uint h = x * 374761393u + y * 668265263u + z * 2147483647u + seed * 1274126177u;
        h = (h ^ (h >> 13)) * 1274126177u;
        h = (h ^ (h >> 16)) * 2246822519u;
        return h ^ (h >> 13);
    }
}
