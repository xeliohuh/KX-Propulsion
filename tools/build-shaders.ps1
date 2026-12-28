<#
.SYNOPSIS
    Compiles src/Shaders into GameData/KXPropulsion/FX/kx-smoke.bundle.
.DESCRIPTION
    Needs Unity 2019.4.18f1, the version KSP 1.12 runs on. The Unity project is temporary.
.EXAMPLE
    tools/build-shaders.ps1
#>
param([string]$Unity = 'C:\Program Files\Unity\Hub\Editor\2019.4.18f1\Editor\Unity.exe')

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
if (-not (Test-Path $Unity)) { throw "No Unity editor at $Unity" }

$project = Join-Path ([IO.Path]::GetTempPath()) 'kx-smoke-shaders'
$output = Join-Path $project 'Bundles'
New-Item -ItemType Directory -Force "$project\Assets\Editor", "$project\ProjectSettings", "$project\Packages" | Out-Null
Copy-Item -Force (Join-Path $root 'src\Shaders\*.shader') "$project\Assets"
Copy-Item -Force (Join-Path $root 'src\Shaders\BuildSmokeBundle.cs') "$project\Assets\Editor"
[IO.File]::WriteAllText("$project\ProjectSettings\ProjectVersion.txt", "m_EditorVersion: 2019.4.18f1`n")
[IO.File]::WriteAllText("$project\Packages\manifest.json", "{ `"dependencies`": { `"com.unity.modules.assetbundle`": `"1.0.0`" } }`n")

$log = Join-Path $project 'build.log'
$run = Start-Process -FilePath $Unity -PassThru -ArgumentList '-batchmode', '-projectPath', "`"$project`"",
    '-executeMethod', 'BuildSmokeBundle.Build', '-bundleOutput', "`"$output`"", '-logFile', "`"$log`""
# Not -Wait, which would also wait for the licensing helper that Unity leaves running.
$handle = $run.Handle
$run.WaitForExit()
Select-String -Path $log -Pattern 'Shader error|error CS|warning in|No valid Unity' | Select-Object -Unique -ExpandProperty Line
if ($run.ExitCode) { throw "Unity failed with code $($run.ExitCode). See $log" }
Copy-Item -Force "$output\kx-smoke.bundle" (Join-Path $root 'GameData\KXPropulsion\FX\kx-smoke.bundle')
Get-Item (Join-Path $root 'GameData\KXPropulsion\FX\kx-smoke.bundle') | Select-Object Name, Length
