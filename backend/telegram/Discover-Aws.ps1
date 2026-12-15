param([string[]]$Regions = @('ap-south-1', 'us-east-1'))

$ErrorActionPreference = 'Stop'
$null = aws sts get-caller-identity --region $Regions[0] --no-cli-pager
if ($LASTEXITCODE -ne 0) { throw 'AWS identity check failed. Resolve CLI connectivity or credentials before deployment.' }

Write-Host 'S3 buckets (account-wide)'
aws s3api list-buckets --region $Regions[0] --query 'Buckets[].Name' --output json --no-cli-pager

foreach ($region in $Regions) {
    Write-Host "Lambda functions in $region"
    aws lambda list-functions --region $region --query 'Functions[].{Name:FunctionName,Runtime:Runtime,LastModified:LastModified}' --output json --no-cli-pager
    Write-Host "HTTP APIs in $region"
    aws apigatewayv2 get-apis --region $region --query 'Items[].{Name:Name,Id:ApiId}' --output json --no-cli-pager
    Write-Host "REST APIs in $region"
    aws apigateway get-rest-apis --region $region --query 'items[].{Name:name,Id:id}' --output json --no-cli-pager
    Write-Host "DynamoDB tables in $region"
    aws dynamodb list-tables --region $region --query TableNames --output json --no-cli-pager
    Write-Host "CloudFormation stacks in $region"
    aws cloudformation describe-stacks --region $region --query 'Stacks[].{Name:StackName,Status:StackStatus}' --output json --no-cli-pager
}
