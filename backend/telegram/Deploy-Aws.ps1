param(
    [ValidatePattern('^[a-zA-Z][a-zA-Z0-9-]{0,44}$')]
    [string]$StackName = 'terrasift-course',
    [string]$Region = 'ap-south-1',
    [ValidatePattern('^-[0-9]+$')]
    [string]$MaintenanceChatId
)

$ErrorActionPreference = 'Stop'
$env:AWS_PAGER = ''
$templatePath = Join-Path $PSScriptRoot 'terrasift.template.json'

function Invoke-Aws {
    param([Parameter(Mandatory)][string[]]$Arguments)
    $result = aws @Arguments --region $Region --no-cli-pager
    if ($LASTEXITCODE -ne 0) { throw "AWS command failed ($($Arguments[0..1] -join ' '))." }
    return $result
}

Write-Host "Checking AWS access in $Region"
$null = Invoke-Aws -Arguments @('sts', 'get-caller-identity', '--cli-connect-timeout', '5', '--cli-read-timeout', '5')
Write-Host 'Validating the CloudFormation template'
$null = Invoke-Aws -Arguments @('cloudformation', 'validate-template', '--template-body', "file://$templatePath")
Write-Host 'Deploying API Gateway, Lambda functions, S3, and DynamoDB'
$deployArguments = @('cloudformation', 'deploy', '--template-file', $templatePath, '--stack-name', $StackName, '--capabilities', 'CAPABILITY_IAM', '--no-fail-on-empty-changeset')
if ($MaintenanceChatId) { $deployArguments += @('--parameter-overrides', "MaintenanceChatId=$MaintenanceChatId") }
Invoke-Aws -Arguments $deployArguments

$stack = Invoke-Aws -Arguments @('cloudformation', 'describe-stacks', '--stack-name', $StackName, '--query', 'Stacks[0].Outputs', '--output', 'json') | ConvertFrom-Json
$values = @{}
foreach ($output in $stack) { $values[$output.OutputKey] = $output.OutputValue }

foreach ($name in @($values.FunctionName, $values.WorkerFunctionName)) {
    $state = Invoke-Aws -Arguments @('lambda', 'get-function-configuration', '--function-name', $name, '--query', 'State', '--output', 'text')
    if ($state -ne 'Active') { throw "Lambda $name is $state." }
}
$null = Invoke-Aws -Arguments @('s3api', 'head-bucket', '--bucket', $values.PhotosBucket)
$tableStatus = Invoke-Aws -Arguments @('dynamodb', 'describe-table', '--table-name', $values.ReportsTable, '--query', 'Table.TableStatus', '--output', 'text')
if ($tableStatus -ne 'ACTIVE') { throw "DynamoDB table $($values.ReportsTable) is $tableStatus." }

Write-Host 'Checking the report history index'
for ($attempt = 1; $attempt -le 60; $attempt++) {
    $index = Invoke-Aws -Arguments @('dynamodb', 'describe-table', '--table-name', $values.ReportsTable, '--query', "Table.GlobalSecondaryIndexes[?IndexName=='ReporterReports'].IndexStatus | [0]", '--output', 'text')
    if ($index -eq 'ACTIVE') { break }
    if ($attempt -eq 60) { throw 'The report history index is still being built. Rerun this script to check it again.' }
    Start-Sleep -Seconds 5
}

for ($attempt = 1; $attempt -le 5; $attempt++) {
    try {
        $health = Invoke-RestMethod -Uri $values.HealthUrl -TimeoutSec 10
        if ($health.service -ne 'terrasift' -or $health.status -ne 'ok') { throw 'Unexpected health response.' }
        break
    } catch {
        if ($attempt -eq 5) { throw }
        Start-Sleep -Seconds 4
    }
}

Write-Host 'Verified both Lambda functions, the S3 bucket, the DynamoDB table, and the API health route.'
$stack | Format-Table OutputKey, OutputValue -AutoSize
