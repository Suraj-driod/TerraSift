param(
    [string]$StackName = 'terrasift-course',
    [string]$Region = 'ap-south-1',
    [switch]$ReplaceExistingWebhook
)

$ErrorActionPreference = 'Stop'
$functionName = aws cloudformation describe-stacks --stack-name $StackName --region $Region `
    --query "Stacks[0].Outputs[?OutputKey=='FunctionName'].OutputValue | [0]" --output text --no-cli-pager
if ($LASTEXITCODE -ne 0) { throw 'Could not read the TerraSift stack outputs.' }
if (-not $functionName -or $functionName -eq 'None') { throw 'The TerraSift webhook Lambda is missing from the stack outputs.' }

$requestPath = [System.IO.Path]::GetTempFileName()
$resultPath = [System.IO.Path]::GetTempFileName()
try {
    $request = @{ action = 'configureWebhook'; replaceExisting = $ReplaceExistingWebhook.IsPresent }
    $request | ConvertTo-Json -Compress | Set-Content -LiteralPath $requestPath -Encoding ascii
    $response = aws lambda invoke --region $Region --function-name $functionName `
        --payload "fileb://$requestPath" --log-type Tail --output json --no-cli-pager $resultPath
    if ($LASTEXITCODE -ne 0) { throw 'Could not invoke the webhook Lambda.' }

    $result = Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json
    $invocation = $response | ConvertFrom-Json
    if ($invocation.FunctionError) {
        if ($invocation.LogResult) {
            $tail = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($invocation.LogResult))
            $failure = [regex]::Match($tail, 'TerraSift operation failed[^\r\n]*')
            if ($failure.Success) { Write-Host $failure.Value }
        }
        throw "Webhook setup failed. Check the SecureString in Mumbai and the CloudWatch log group /aws/lambda/$functionName."
    }
    if (-not $result.configured) { throw $result.reason }
    Write-Host "Telegram webhook configured. Pending Telegram updates: $($result.pendingUpdates)."
    Write-Host 'Open the bot in Telegram and send /start in a private chat.'
} finally {
    Remove-Item -LiteralPath $requestPath, $resultPath -ErrorAction SilentlyContinue
}
