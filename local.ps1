param([ValidateSet('Config','Core','Stop','ChatConfig','ChatPrepare','ImportWorkflows','N8nStart','ChatStart','WhatsAppStart')][string]$Mode='Config')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$docker=(Get-Command docker.exe -ErrorAction SilentlyContinue).Source
if (!$docker) {$docker=Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'}
if (!(Test-Path -LiteralPath $docker)) { throw 'Docker Desktop CLI was not found' }
$env:PATH=(Split-Path -Parent $docker)+';'+$env:PATH
function Dc { & $docker compose @script:cfg @args; if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed ($LASTEXITCODE)" } }
$envLine = Get-Content -LiteralPath .env.local | Where-Object { $_ -like 'MONGODB_URI=*' } | Select-Object -First 1
$offline = $envLine -eq 'MONGODB_URI=mongodb://local-mongo:27017/clinicdesk_local_demo'
$cfg=@('--parallel','1','--env-file','.env.local','-f','compose.local.yml','-f','infra/docker-compose.yml','-f','compose.chat.local.yml')
switch ($Mode) {
  Config { Dc config --quiet }
  Core {
    if ($offline) {
      Dc up -d --wait --wait-timeout 140 local-mongo
    }
    Dc up -d --build local-api local-web
    if ($offline) {
      Dc exec -T local-api node scripts/seed.js S0 --keep
    }
  }
  Stop { Dc stop }
  ChatConfig { Dc --profile chat --profile whatsapp config --quiet }
  ChatPrepare {
    Dc up -d chatwoot-db redis
    Dc run --rm chatwoot bundle exec rails db:chatwoot_prepare
  }
  ImportWorkflows {
    $workflowDir=Join-Path $PSScriptRoot 'local-workflows'
    if (!(Test-Path -LiteralPath $workflowDir)) { $workflowDir=Join-Path $PSScriptRoot 'n8n/workflows' }
    $mount=$workflowDir+':/demo-workflows:ro'
    Dc run --rm -T -v $mount n8n import:workflow --separate --input=/demo-workflows
  }
  N8nStart { Dc up -d n8n }
  ChatStart { Dc up -d chatwoot chatwoot-sidekiq n8n }
  WhatsAppStart { Dc up -d redis waha }
}
