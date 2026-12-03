param([ValidateSet('check','start','stop','logs','restart')][string]$Action='check', [ValidateSet('bridge','host')][string]$Profile='bridge')
$ErrorActionPreference='Stop'
$dockerCommand=Get-Command docker -ErrorAction SilentlyContinue
$dockerPath=if($dockerCommand){$dockerCommand.Source}else{$null}
if(-not $dockerPath){
 foreach($candidate in @("$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin\docker.exe", "$env:ProgramFiles\Docker\Docker\resources\bin\docker.exe")){
  if(Test-Path -LiteralPath $candidate){$dockerPath=$candidate;break}
 }
}
if(-not $dockerPath){throw 'Docker CLI not found. Install/start Docker Desktop. See docs/LiveKitLocalSetup.md.'}
$compose=Join-Path $PSScriptRoot $(if($Profile -eq 'bridge'){'compose.bridge.yaml'}else{'compose.yaml'})
Write-Host "LiveKit local profile: $Profile"
$engineType = & $dockerPath info --format '{{.OSType}}'
if($LASTEXITCODE -ne 0){throw 'Docker engine is not ready. Start Docker Desktop.'}
if($engineType -ne 'linux'){throw 'Switch Docker Desktop to Linux containers.'}
& $dockerPath compose version
if($LASTEXITCODE -ne 0){throw 'Docker Compose v2 is required.'}
& $dockerPath compose -f $compose config --quiet
if($LASTEXITCODE -ne 0){throw 'Compose validation failed.'}
switch($Action){
 'check' { Write-Host 'Engine and Compose checked. Default bridge profile uses localhost TCP only. Host networking is required only with -Profile host. This is NOT a media test.' }
 'start' {
  $existing=& $dockerPath compose -f $compose ps -q livekit
  if($existing){Write-Host 'Stack already exists. Inspect logs or use restart.';break}
  foreach($port in @(7880,7881)){
   if(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue){throw "TCP port $port is occupied. No process was stopped."}
  }
  if($Profile -eq 'host' -and (Get-NetUDPEndpoint -LocalPort 7882 -ErrorAction SilentlyContinue)){throw 'UDP 7882 is occupied. No process was stopped.'}
  & $dockerPath compose -f $compose up -d
 }
 'stop' { & $dockerPath compose -f $compose down }
 'logs' { & $dockerPath compose -f $compose logs --tail 100 -f livekit }
 'restart' { & $dockerPath compose -f $compose restart livekit }
}
if($LASTEXITCODE -ne 0){throw "Docker command failed with code $LASTEXITCODE"}

