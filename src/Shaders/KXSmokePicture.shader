// Lays a marched picture of the smoke over the scene. See SmokeVolume.cs.
Shader "Hidden/KXPropulsion/SmokePicture"
{
    SubShader
    {
        Tags { "Queue" = "Transparent-1" "RenderType" = "Transparent" "IgnoreProjector" = "True" }
        Cull Off ZWrite Off ZTest Always

        Pass
        {
            Blend One SrcAlpha, Zero One
            CGPROGRAM
            #pragma target 5.0
            #pragma only_renderers d3d11
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"

            struct Screen { float4 pos : SV_Position; float2 uv : TEXCOORD0; };
            Screen Vert(uint id : SV_VertexID)
            {
                Screen o;
                o.uv = float2((id << 1) & 2, id & 2);
                o.pos = float4(o.uv * 2 - 1, 0.5, 1);
                return o;
            }

            sampler2D_float _CameraDepthTexture;
            Texture2D<float4> _KXPicture;
            float4 _KXPictureSize;      // width, height, and their inverses
            float4 Frag(Screen i) : SV_Target
            {
                float2 uv = i.pos.xy * (_ScreenParams.zw - 1);
                if (_ProjectionParams.x > 0) uv.y = 1 - uv.y;
                float here = Linear01Depth(SAMPLE_DEPTH_TEXTURE_LOD(_CameraDepthTexture, float4(uv, 0, 0)));
                float2 at = uv * _KXPictureSize.xy - 0.5;
                int2 base = floor(at);
                float2 part = at - base;
                float4 sum = 0;
                float total = 0;
                // Blur away the march's dither, but not across the edges of solid things.
                for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++)
                {
                    int2 c = clamp(base + int2(x, y), 0, (int2)_KXPictureSize.xy - 1);
                    float there = Linear01Depth(SAMPLE_DEPTH_TEXTURE_LOD(_CameraDepthTexture, float4((c + 0.5) * _KXPictureSize.zw, 0, 0)));
                    float2 off = abs(float2(x, y) - part);
                    float w = saturate(1 - off.x * 0.5) * saturate(1 - off.y * 0.5);
                    w *= 1 / (1e-3 + abs(here - there) / max(here, 1e-6)) + 1e-4;
                    sum += _KXPicture.Load(int3(c, 0)) * w;
                    total += w;
                }
                return sum / total;
            }
            ENDCG
        }
    }
}
