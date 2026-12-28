<#
.SYNOPSIS
    Compiles src/*.cs into GameData/KXPropulsion/Plugins/KXPropulsion.dll.
.DESCRIPTION
    Uses the C# compiler that ships with Windows, so there is nothing else to install.
    KSP's own assemblies are only referenced, never copied.
.EXAMPLE
    tools/build-plugin.ps1 -KspPath "C:\Program Files (x86)\Steam\steamapps\common\Kerbal Space Program"
#>
param([Parameter(Mandatory)][string]$KspPath)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$managed = Join-Path $KspPath 'KSP_x64_Data\Managed'
if (-not (Test-Path (Join-Path $managed 'Assembly-CSharp.dll'))) { throw "No KSP install at $KspPath" }

$out = Join-Path $root 'GameData\KXPropulsion\Plugins'
New-Item -ItemType Directory -Force $out | Out-Null
$names = 'mscorlib', 'System', 'System.Core', 'Assembly-CSharp', 'Assembly-CSharp-firstpass', 'UnityEngine', 'UnityEngine.UI', 'UnityEngine.CoreModule',
    'UnityEngine.ParticleSystemModule', 'UnityEngine.PhysicsModule', 'UnityEngine.AnimationModule', 'UnityEngine.AssetBundleModule'
$references = $names | ForEach-Object { '/r:' + (Join-Path $managed "$_.dll") }
$sources = Get-ChildItem (Join-Path $root 'src') -Filter *.cs | ForEach-Object FullName

# The old compiler cannot write to long paths, so build in the temp folder and copy.
$built = Join-Path ([IO.Path]::GetTempPath()) 'KXPropulsion.dll'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /nostdlib /noconfig /target:library /optimize+ /warn:4 /nowarn:1701,1702 `
    "/out:$built" $references $sources
if ($LASTEXITCODE) { throw 'Compilation failed' }
Move-Item -Force $built $out
Get-Item (Join-Path $out 'KXPropulsion.dll') | Select-Object Name, Length
