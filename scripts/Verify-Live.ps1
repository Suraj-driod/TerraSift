param([string]$StackName='terrasift-course',[string]$Region='ap-south-1')
$ErrorActionPreference='Stop'
$outputs = aws cloudformation describe-stacks --stack-name $StackName --region $Region --query 'Stacks[0].Outputs' --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Stack discovery failed.' }
$table = ($outputs | Where-Object OutputKey -eq ReportsTable).OutputValue
$health = ($outputs | Where-Object OutputKey -eq HealthUrl).OutputValue
$base = $health -replace '/health$',''
if ((Invoke-RestMethod $health).status -ne 'ok') { throw 'Webhook health check failed.' }
# CLI auto-pagination includes every table page. Only project the comparison fields.
$names = [IO.Path]::GetTempFileName()
try {
    '{"#s":"status"}' | Set-Content -LiteralPath $names -Encoding ascii
    $items = aws dynamodb scan --region $Region --table-name $table --projection-expression 'id,#s,createdAt' --expression-attribute-names "file://$names" --output json | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Database comparison failed.' }
} finally { Remove-Item -LiteralPath $names }
$expected = @{}
$counts = @{open=0; assigned=0; in_progress=0; resolved=0}
foreach ($item in $items.Items) {
    $state=$item.status.S
    if ($item.id.S -cmatch '^(?:TS-\d{1,20}|WTA-[A-Z0-9]{6,12})$' -and $state -and $counts.ContainsKey($state) -and $item.createdAt.S) {
        $expected[$item.id.S]=$state
        $counts[$state]++
    }
}
$first=Invoke-RestMethod "$base/reports?pageSize=100"
$rows=@($first.reports)
for ($page=2; $page -le [Math]::Ceiling($first.total/100); $page++) {
    $rows += (Invoke-RestMethod "$base/reports?pageSize=100&page=$page&revision=$($first.revision)").reports
}
$stats=(Invoke-RestMethod "$base/stats").stats
if ($rows.Count -ne $expected.Count -or $stats.total -ne $expected.Count) { throw 'Totals differ. Retry after the cache expires if a report just changed.' }
foreach ($r in $rows) {
    if ($expected[$r.id] -ne $r.status) { throw 'Public report status differs from the table.' }
    if (@($r.PSObject.Properties.Name | Where-Object { $_ -notin @('id','status','createdAt','updatedAt','priority','wasteType','history') }).Count) { throw 'Unexpected public field.' }
}
foreach ($state in $counts.Keys) {
    if ($stats.byStatus.$state -ne $counts[$state]) { throw "Count mismatch for $state" }
}
$rate=if ($expected.Count) { [Math]::Floor(100*$counts.resolved/$expected.Count+0.5) } else { 0 }
if ($stats.resolutionRate -ne $rate) { throw 'Resolution rate differs.' }
Write-Host "Verified webhook health, $($rows.Count) public reports, field names, status counts and resolution rate ($rate%)."
