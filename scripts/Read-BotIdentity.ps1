param([string]$Region, [string]$FunctionName, [string]$Parameter, [string]$Webhook)
$ErrorActionPreference = 'Stop'
# Reuse the webhook's SSM access. The temporary function has no API route.
$role = aws lambda get-function-configuration --region $Region --function-name $FunctionName --query Role --output text
if ($LASTEXITCODE -ne 0) { throw 'Could not discover the webhook execution role.' }
$name = 'terrasift-identity-' + [Guid]::NewGuid().ToString('N')
$work = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) $name)
$created = $false
try {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'telegram-identity.cjs') -Destination (Join-Path $work 'index.js')
    $zip = Join-Path $work 'source.zip'
    Compress-Archive -LiteralPath (Join-Path $work 'index.js') -DestinationPath $zip
    aws lambda create-function --region $Region --function-name $name --runtime nodejs24.x --handler index.handler --role $role --timeout 20 --zip-file "fileb://$zip" --environment "Variables={TOKEN_PARAMETER=$Parameter,EXPECTED_URL=$Webhook}" --query FunctionName --output text | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the temporary bot identity reader.' }
    $created = $true
    aws lambda wait function-active-v2 --region $Region --function-name $name
    if ($LASTEXITCODE -ne 0) { throw 'Temporary identity reader failed to activate.' }
    $out = Join-Path $work 'response.json'
    $invoke = aws lambda invoke --region $Region --function-name $name $out --output json | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $invoke.FunctionError) { throw 'Telegram identity lookup failed.' }
    $result = Get-Content -Raw -LiteralPath $out | ConvertFrom-Json
    if (!$result.webhookMatches -or $result.username -notmatch '^[a-zA-Z0-9_]{5,32}$') { throw 'The expected bot webhook could not be verified.' }
    $result.username
} finally {
    if ($created) {
        aws lambda delete-function --region $Region --function-name $name | Out-Null
        if ($LASTEXITCODE -ne 0) { Write-Warning "Clean up temporary Lambda $name." }
    }
    Get-ChildItem -LiteralPath $work.FullName -File | Remove-Item
    Remove-Item -LiteralPath $work.FullName
}

