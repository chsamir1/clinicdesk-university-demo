param([switch]$WriteSyntheticMessage)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$vals = @{}
Get-Content -LiteralPath .env.local | ForEach-Object {
    if ($_ -match '^([^#=]+)=(.*)$') {
        $vals[$matches[1]] = $matches[2].Trim('"').Trim("'")
    }
}
if ($vals.CHATWOOT_URL -ne 'http://chatwoot:3000' -or
    !$vals.LOCAL_CHATWOOT_WIDGET_TOKEN) {
    throw 'Configure the local Chatwoot website inbox and widget token first.'
}
$base = 'http://127.0.0.1:5300/api/v1/widget'
$query = '?website_token=' + [uri]::EscapeDataString($vals.LOCAL_CHATWOOT_WIDGET_TOKEN)
try {
    $config = Invoke-RestMethod -Uri ($base + '/config' + $query) -Method Post -Body '{}' -ContentType 'application/json' -TimeoutSec 85
    $auth = $config.website_channel_config.auth_token
    if (!$auth) { throw 'No local widget auth token returned.' }
} catch {
    throw 'Local Chatwoot widget configuration failed; check service startup.'
}
'Local widget config authenticated'
if (!$WriteSyntheticMessage) { return }
# Only create a message in the isolated demo database and website inbox.
if ($vals.MONGODB_URI -ne 'mongodb://local-mongo:27017/clinicdesk_local_demo' -or $vals.DB_NAME -ne 'clinicdesk_local_demo') {
    throw 'Synthetic message test is restricted to the local demo.'
}
$headers = @{ 'X-Auth-Token' = $auth }
$body = @{
    contact = @{ name = 'ClinicDesk Synthetic Demo' }
    message = @{ content = 'ClinicDesk university demo: list fictional doctors' }
} | ConvertTo-Json -Depth 4 -Compress
try {
    $conversation = Invoke-RestMethod -Uri ($base + '/conversations' + $query) -Method Post -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 95
    'Fresh local synthetic conversation submitted; ID ' + $conversation.id
} catch {
    throw 'Message submit not confirmed. Check the inbox before retrying.'
}
for ($i = 1; $i -le 5; $i++) {
    Start-Sleep -Seconds 22
    try {
        $messages = Invoke-RestMethod -Uri ($base + '/messages' + $query) -Method Get -Headers $headers -TimeoutSec 65
        $json = $messages | ConvertTo-Json -Depth 12 -Compress
        if ($json -match 'Aamir Sheikh' -and $json -match 'Bushra Malik' -and $json -match 'Hamza Qureshi') {
            'VERIFIED: synthetic widget conversation received fictional Groq/MCP doctor roster'
            return
        }
        "Reply not yet visible, poll $i"
    } catch { "Reply poll $i failed; checking again." }
}
throw 'Delivery not verified; inspect the worker and n8n execution before creating another test.'
