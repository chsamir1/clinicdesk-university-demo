$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$keyLine = Get-Content -LiteralPath (Join-Path $root '.env.local') |
    Where-Object { $_ -like 'N8N_WEBHOOK_KEY=*' } | Select-Object -First 1
if (!$keyLine) { throw 'Local webhook key is missing.' }
$key = $keyLine.Substring('N8N_WEBHOOK_KEY='.Length)
try {
    $health = Invoke-RestMethod 'http://localhost:5180/api/health' -TimeoutSec 15
    if ($health.db -ne 'ok') { throw 'ClinicDesk database is not healthy.' }
    'ClinicDesk API and MongoDB: OK'
    $uri = 'http://localhost:5678/webhook/clinicdesk-local-groq-smoke'
    $rejectCode = 0
    try {
        $reject = Invoke-WebRequest $uri -Method Post -Body '{}' -ContentType 'application/json' -UseBasicParsing -TimeoutSec 15
        $rejectCode = [int]$reject.StatusCode
    } catch {
        if ($_.Exception.Response) { $rejectCode = [int]$_.Exception.Response.StatusCode } else { throw }
    }
    if ( $rejectCode -notin @(401, 403)) { throw 'Private webhook did not reject an unauthenticated request.' }
    'n8n webhook authentication: OK'
    $answer = Invoke-RestMethod $uri -Method Post -Body '{}' -ContentType 'application/json' -Headers @{'x-api-key' = $key} -TimeoutSec 100
    $text = [string]$answer.output
    if ($text -notmatch '(?i)Aamir' -or $text -notmatch '(?i)Bushra' -or $text -notmatch '(?i)Hamza') {
        throw 'The model did not return the three expected demo doctors.'
    }
    'Groq -> n8n -> read-only MCP -> ClinicDesk: OK'
    $text
    'Synthetic demo only. No messages or patient data were sent.'
} finally {
    Remove-Variable key,keyLine -ErrorAction SilentlyContinue
}
