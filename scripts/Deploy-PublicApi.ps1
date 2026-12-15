param([string]$StackName = 'terrasift-course', [string]$Region = 'ap-south-1')
$ErrorActionPreference = 'Stop'
$env:AWS_PAGER = ''
$root = Split-Path $PSScriptRoot -Parent
function Read-Aws([string[]]$CliArgs) {
    $value = aws @CliArgs --region $Region --no-cli-pager
    if ($LASTEXITCODE -ne 0) { throw "AWS operation failed: $($CliArgs[0]) $($CliArgs[1])" }
    return $value
}
$outputs = Read-Aws @('cloudformation','describe-stacks','--stack-name',$StackName,'--query','Stacks[0].Outputs','--output','json') | ConvertFrom-Json
$table = ($outputs | Where-Object OutputKey -eq ReportsTable).OutputValue
$health = ($outputs | Where-Object OutputKey -eq HealthUrl).OutputValue
$api = Read-Aws @('cloudformation','describe-stack-resource','--stack-name',$StackName,'--logical-resource-id','Api','--query','StackResourceDetail.PhysicalResourceId','--output','text')
if (!$table -or !$health -or !$api) { throw 'Missing required outputs or API resource.' }
$base = $health -replace '/health$',''
$template = [IO.Path]::GetTempFileName()
try {
    node (Join-Path $root 'infrastructure/cloudformation/public-api.cjs') $template
    if ($LASTEXITCODE -ne 0) { throw 'Template generation failed.' }
    Read-Aws @('cloudformation','deploy','--stack-name',"$StackName-public-api",'--template-file',$template,'--capabilities','CAPABILITY_IAM','--parameter-overrides',"TableName=$table","ApiId=$api",'--no-fail-on-empty-changeset')
} finally { Remove-Item -LiteralPath $template }
$summary = Invoke-RestMethod "$base/stats"
$list = Invoke-RestMethod "$base/reports?pageSize=5"
if ($null -eq $summary.stats.total -or $null -eq $list.total) { throw 'Public routes failed verification.' }
if ($list.reports.Count) {
    $first = $list.reports[0].id
    if ((Invoke-RestMethod "$base/reports/$first").report.id -ne $first) { throw 'Report detail verification failed.' }
}
$parameter = Read-Aws @('cloudformation','describe-stacks','--stack-name',$StackName,'--query',"Stacks[0].Parameters[?ParameterKey=='TelegramTokenParameter'].ParameterValue | [0]",'--output','text')
$webhookFunction = ($outputs | Where-Object OutputKey -eq FunctionName).OutputValue
$botName = & (Join-Path $PSScriptRoot 'Read-BotIdentity.ps1') -Region $Region -FunctionName $webhookFunction -Parameter $parameter -Webhook "$base/telegram"
$config = Join-Path $root 'frontend/.env.local'
$other = if (Test-Path -LiteralPath $config) { Get-Content -LiteralPath $config | Where-Object { $_ -notmatch '^\s*VITE_(API_BASE_URL|TELEGRAM_BOT_USERNAME)=' } }
@($other | Where-Object { $null -ne $_ }) + @("VITE_API_BASE_URL=$base","VITE_TELEGRAM_BOT_USERNAME=$botName") | Set-Content -LiteralPath $config -Encoding ascii
Write-Host "Verified $($list.total) public reports. Local frontend configured for $base and @$botName."

