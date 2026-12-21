[CmdletBinding()]
param([string]$OutputPath)
if ([string]::IsNullOrWhiteSpace($OutputPath)) { $OutputPath = Join-Path (Split-Path -Parent (Resolve-Path (Join-Path $PSScriptRoot '..')).Path) 'stage-harness-studio-toolkit.zip' }
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (Test-Path -LiteralPath $OutputPath) { throw "Refusing to overwrite existing archive: $OutputPath" }
$required = @('AGENTS.md','DIRECTOR.md','README.md','LICENSE','THIRD_PARTY_NOTICES.md','registry.json','package.json','package-lock.json','src','scenes','assets','production','skills')
foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $root $name))) { throw "Missing required package input: $name" }
}
$paths = @(
  'AGENTS.md','ARCHITECTURE.md','DIRECTOR.md','LICENSE','README.md','THIRD_PARTY_NOTICES.md','VALIDATION.md','.gitignore',
  'package.json','package-lock.json','bun.lock','registry.json','server.mjs',
  'src','assets','scenes','skills','tools','catalog','production','test','docs','episodes','video-monetization-plan',
  'artifacts/studio-gear','artifacts/verify/studio-frame','artifacts/verify/studio-gear-train',
  'artifacts/verify/summary.json','artifacts/verify/kokoro-local',
  'artifacts/core-smoke.mp4','artifacts/core-smoke.mp4.stats.json','artifacts/demo-storm.mp4','artifacts/demo-storm.mp4.stats.json','artifacts/phase0'
)
$files = [System.Collections.Generic.List[System.IO.FileInfo]]::new()
$seen = [System.Collections.Generic.HashSet[string]]::new()
$excluded = [System.Collections.Generic.HashSet[string]]::new()
foreach ($name in $paths) {
  $path = Join-Path $root $name
  if (-not (Test-Path -LiteralPath $path)) { continue }
  $items = if ((Get-Item -LiteralPath $path).PSIsContainer) { Get-ChildItem -LiteralPath $path -Recurse -File } else { @(Get-Item -LiteralPath $path) }
  foreach ($file in $items) {
    $relative = $file.FullName.Substring($root.Length+1).Replace('\','/')
    $exclude = $relative -match '(^|/)(\.git|node_modules|logs|__pycache__|cache|test-results)(/|$)' -or $relative -match '\.log$|\.pyc$|\.zip$|\.env($|\.)' -or $relative -match '/(caption-render-inspect|canvas-check|texture-[01])\.png$'
    if ($exclude) { [void]$excluded.Add($relative); continue }
    if ($seen.Add($relative)) { $files.Add($file) }
  }
}
$textExtensions = @('.mjs','.js','.json','.md','.txt','.yml','.yaml','.ps1','.html','.mjs.map')
$credentialPattern = 'ghp_[A-Za-z0-9]{20,}|github_pat_|-----BEGIN.*PRIVATE KEY-----|AKIA[0-9A-Z]{16}'
foreach ($file in $files) {
  if ($file.Name -ne 'package-delivery.ps1' -and $textExtensions -contains $file.Extension.ToLowerInvariant()) {
    $content = Get-Content -LiteralPath $file.FullName -Raw
    if ($content -match $credentialPattern) { throw "Potential secret in package candidate: $($file.FullName)" }
  }
}
$entries = [System.Collections.Generic.List[object]]::new()
$archivePath = [IO.Path]::GetFullPath($OutputPath)
$stream = [IO.File]::Open($archivePath,[IO.FileMode]::CreateNew)
$archive = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in $files) {
    $relative = $file.FullName.Substring($root.Length+1).Replace('\','/')
    $entryName = 'stage-harness/' + $relative
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$entryName,[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    $entries.Add([ordered]@{path=$relative;bytes=$file.Length;sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash.ToLowerInvariant()})
  }
  $manifest = [ordered]@{
    schemaVersion=1;package='stage-harness-studio-toolkit';kind='local-tested working source + agent instructions; not a release tag or remote commit';
    sourceRoot=$root;runtime='three@0.185.1';baseCommit=((& git -C $root rev-parse HEAD 2>$null) | Select-Object -First 1);
    installedDependenciesExcluded=$true;gitDataExcluded=$true;includedFiles=$entries.Count;excludedPatterns=@('node_modules/','.git/','audio cache','logs and diagnostics','*.log','*.zip');
    excludedCount=$excluded.Count;files=$entries
  }
  $json = $manifest | ConvertTo-Json -Depth 8
  $entry = $archive.CreateEntry('stage-harness/package-manifest.json',[IO.Compression.CompressionLevel]::Optimal)
  $writer = [IO.StreamWriter]::new($entry.Open(),[Text.UTF8Encoding]::new($false));$writer.Write($json);$writer.Dispose()
} finally { $archive.Dispose();$stream.Dispose() }
$reader = [IO.Compression.ZipFile]::OpenRead($archivePath);$requiredEntries = @('stage-harness/AGENTS.md','stage-harness/package.json','stage-harness/registry.json','stage-harness/src/cli/director.mjs','stage-harness/src/studio/gear-train.mjs','stage-harness/artifacts/studio-gear/gear-train-studio.mp4','stage-harness/artifacts/studio-gear/cpu-safe-smoke.mp4','stage-harness/artifacts/verify/kokoro-local/voiceover.wav','stage-harness/package-manifest.json')
try {
  foreach ($entryName in $requiredEntries) { if (-not $reader.GetEntry($entryName)) { throw "Archive missing required file: $entryName" } }
  $outside = $reader.Entries | Where-Object { $_.FullName -match '(^|/)(\.git|node_modules|logs)(/|$)|^((artifacts|3rdparty)/)?secret' }
  if ($outside) { throw "Archive has unexpected sensitive entries: $($outside.FullName -join ',')" }
} finally { $reader.Dispose() }
$metrics = [ordered]@{archive=$archivePath;files=$files.Count;bytes=(Get-Item -LiteralPath $archivePath).Length;sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $archivePath).Hash.ToLowerInvariant();excluded=$excluded.Count;verified=$true}
$metrics | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath ($archivePath + '.manifest.json') -Encoding utf8
$metrics | ConvertTo-Json -Depth 4
