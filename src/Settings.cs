using UnityEngine;

namespace KXPropulsion
{
    /// <summary>Reads the KX_SMOKE block in GameData/KXPropulsion/settings.cfg.</summary>
    public static class Settings
    {
        public static bool Volumetric { get { Load(); return volumetric; } }
        public static int Shrink { get { Load(); return shrink; } }
        public static float Amount { get { Load(); return amount; } }

        static bool loaded, volumetric = true;
        static int shrink = 2;
        static float amount = 1f;

        static void Load()
        {
            if (loaded) return;
            loaded = true;
            foreach (ConfigNode node in GameDatabase.Instance.GetConfigNodes("KX_SMOKE"))
            {
                node.TryGetValue("volumetric", ref volumetric);
                node.TryGetValue("shrink", ref shrink);
                node.TryGetValue("amount", ref amount);
            }
            shrink = Mathf.Clamp(shrink, 1, 4);
            amount = Mathf.Clamp(amount, 0f, 3f);
        }
    }
}
