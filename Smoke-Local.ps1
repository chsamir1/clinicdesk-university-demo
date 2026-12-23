param([switch]$WriteBooking)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$site='http://localhost:5180'
$vals=@{}
Get-Content -LiteralPath .env.local | ForEach-Object { if ($_ -match '^([^#=]+)=(.*)$') {$vals[$Matches[1]]=$Matches[2]} }
if ($WriteBooking -and ($vals.MONGODB_URI -ne 'mongodb://local-mongo:27017/clinicdesk_local_demo' -or $vals.DB_NAME -ne 'clinicdesk_local_demo' -or $vals.BREVO_API_KEY -or $vals.N8N_WHATSAPP_WEBHOOK_URL)) {throw 'Mutation smoke is for isolated synthetic MongoDB without outbound notifications only.'}
$h=Invoke-WebRequest -Uri $site -TimeoutSec 30
if($h.StatusCode -ne 200 -or $h.Content -notmatch 'ClinicDesk'){throw 'Homepage did not render ClinicDesk HTML.'}
'Homepage OK'
$null=Invoke-RestMethod -Uri "$site/api/health" -TimeoutSec 30
'API health JSON OK'
$ds=(Invoke-RestMethod -Uri "$site/api/doctors" -TimeoutSec 30).doctors
if ($ds.Count -ne 3){throw 'Expected exactly 3 seeded doctors.'}
'Three seeded doctors OK'
if ($vals.MONGODB_URI -eq 'mongodb://local-mongo:27017/clinicdesk_local_demo'){
  foreach ($u in @(@('admin@example.com','SEED_ADMIN_PASSWORD','Admin'),@('dr.aamir@example.com','SEED_DOCTOR_PASSWORD','Doctor'))) {
    $pw=$vals[$u[1]]
    if (!$pw){throw 'Missing synthetic staff credential.'}
    $data=@{email=$u[0];password=$pw}|ConvertTo-Json -Compress
    $null=Invoke-RestMethod -Uri "$site/api/auth/login" -Method Post -Body $data -ContentType 'application/json' -TimeoutSec 30
    "$($u[2]) login OK"
  }
}
if (!$WriteBooking){return}
$slot=$null
foreach ($delta in (1..6)){
  $date=[DateTime]::UtcNow.AddHours(5).AddDays($delta).ToString('yyyy-MM-dd')
  foreach ($doc in $ds) {
    $avail=Invoke-RestMethod -Uri "$site/api/doctors/$($doc.id)/slots?date=$date" -TimeoutSec 30
    if ($avail.slots.Count -gt 0) {
      $slot=$avail.slots[0]
      $docId=$doc.id
      break
    }
  }
  if ($slot){break}
}
if (!$slot){throw 'No synthetic slot found in the next 6 days.'}
$mail='local-demo-'+[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()+'@example.com'
$start=([datetimeoffset]$slot.start).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$data=@{doctorId=$docId;start=$start;name='Local Demo Patient';phone='03000000000';email=$mail;reason='Synthetic localhost smoke';emailOptIn=$false}|ConvertTo-Json -Compress
$b=Invoke-WebRequest -Uri "$site/api/bookings" -Method Post -Body $data -ContentType 'application/json' -TimeoutSec 30
if ($b.StatusCode -ne 201){throw 'Synthetic booking did not succeed.'}
'Synthetic booking HTTP 201 OK (local database only)'
