const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const ref = name => ({ Ref: name });
const sub = value => ({ 'Fn::Sub': value });
const get = (name, attribute) => ({ 'Fn::GetAtt': [name, attribute] });
const resource = (Type, Properties) => ({ Type, Properties });
const allow = (Action, Resource) => ({ Effect: 'Allow', Action, Resource });
const functionName = sub('${AWS::StackName}-telegram');
const workerName = sub('${AWS::StackName}-report-worker');
const webhook = sub('${Api.ApiEndpoint}/telegram');
const readSource = name => readFileSync(join(__dirname, name), 'utf8');
function inlineSource(entry) {
  return readSource(entry).replace(/require\('\.\/(bot-api|report-flow)\.cjs'\)/g, (_, name) => `(() => {
    const module = { exports: {} };
    ${readSource(`${name}.cjs`)}
    return module.exports;
  })()`);
}
const logActions = suffix => allow(['logs:CreateLogStream', 'logs:PutLogEvents'], sub('arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${AWS::StackName}-' + suffix + ':log-stream:*'));
const readToken = allow('ssm:GetParameter', sub('arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter${TelegramTokenParameter}'));

function lambdaRole(statements) {
  return resource('AWS::IAM::Role', {
    AssumeRolePolicyDocument: {
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
    },
    Policies: [{
      PolicyName: 'TerraSiftOperations',
      PolicyDocument: { Version: '2012-10-17', Statement: statements },
    }],
  });
}

const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description: 'TerraSift Telegram waste reporting',
  Parameters: {
    TelegramTokenParameter: { Type: 'String', Default: '/terrasift/telegram/bot-token', AllowedPattern: '/[a-zA-Z0-9_./-]+' },
    MaintenanceChatId: { Type: 'String', Default: '', AllowedPattern: '(-[0-9]+)?' },
  },
  Resources: {
    Reports: {
      ...resource('AWS::DynamoDB::Table', {
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: ['id', 'chat', 'createdAt'].map(AttributeName => ({ AttributeName, AttributeType: 'S' })),
        KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
        GlobalSecondaryIndexes: [{ IndexName: 'ReporterReports', Projection: { ProjectionType: 'ALL' },
          KeySchema: [{ AttributeName: 'chat', KeyType: 'HASH' }, { AttributeName: 'createdAt', KeyType: 'RANGE' }],
        }],
      }),
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    },
    Photos: {
      ...resource('AWS::S3::Bucket', {
        BucketEncryption: { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }] },
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true,
        },
        LifecycleConfiguration: { Rules: [{ Id: 'ExpireReportPhotos', Status: 'Enabled', Prefix: 'photos/', ExpirationInDays: 30 }] },
      }),
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    },
    Logs: resource('AWS::Logs::LogGroup', {
      LogGroupName: sub('/aws/lambda/${AWS::StackName}-telegram'), RetentionInDays: 7,
    }),
    WorkerLogs: resource('AWS::Logs::LogGroup', {
      LogGroupName: sub('/aws/lambda/${AWS::StackName}-report-worker'), RetentionInDays: 7,
    }),
    FunctionRole: lambdaRole([logActions('telegram'), readToken, allow('lambda:InvokeFunction', get('Worker', 'Arn'))]),
    WorkerRole: lambdaRole([
      logActions('report-worker'), readToken,
      allow(['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'], get('Reports', 'Arn')),
      allow('dynamodb:Query', sub('${Reports.Arn}/index/ReporterReports')),
      allow(['s3:PutObject', 's3:GetObject'], sub('${Photos.Arn}/photos/*')),
      allow(['rekognition:DetectLabels', 'polly:SynthesizeSpeech'], '*'),
    ]),
    Bot: {
      ...resource('AWS::Lambda::Function', {
        FunctionName: functionName,
        Runtime: 'nodejs24.x', Handler: 'index.webhook', MemorySize: 128, Timeout: 28,
        Role: get('FunctionRole', 'Arn'),
        Code: { ZipFile: inlineSource('webhook.cjs') },
        Environment: { Variables: { WORKER: ref('Worker'), TOKEN_PARAMETER: ref('TelegramTokenParameter'), WEBHOOK_URL: webhook, MAINTENANCE_CHAT: ref('MaintenanceChatId') } },
      }),
      DependsOn: 'Logs',
    },
    Worker: {
      ...resource('AWS::Lambda::Function', {
        FunctionName: workerName,
        Runtime: 'nodejs24.x', Handler: 'index.worker', MemorySize: 256, Timeout: 60,
        Role: get('WorkerRole', 'Arn'),
        Code: { ZipFile: inlineSource('handler.cjs') },
        Environment: { Variables: { TABLE: ref('Reports'), BUCKET: ref('Photos'), TOKEN_PARAMETER: ref('TelegramTokenParameter'), MAINTENANCE_CHAT: ref('MaintenanceChatId') } },
      }),
      DependsOn: 'WorkerLogs',
    },
    WorkerRetry: resource('AWS::Lambda::EventInvokeConfig', {
      FunctionName: ref('Worker'), Qualifier: '$LATEST', MaximumEventAgeInSeconds: 300, MaximumRetryAttempts: 2,
    }),
    Api: resource('AWS::ApiGatewayV2::Api', { Name: ref('AWS::StackName'), ProtocolType: 'HTTP' }),
    Integration: resource('AWS::ApiGatewayV2::Integration', {
      ApiId: ref('Api'), IntegrationType: 'AWS_PROXY', IntegrationUri: get('Bot', 'Arn'), PayloadFormatVersion: '2.0', TimeoutInMillis: 29000,
    }),
    Route: resource('AWS::ApiGatewayV2::Route', {
      ApiId: ref('Api'), RouteKey: 'POST /telegram', Target: sub('integrations/${Integration}'),
    }),
    HealthRoute: resource('AWS::ApiGatewayV2::Route', {
      ApiId: ref('Api'), RouteKey: 'GET /health', Target: sub('integrations/${Integration}'),
    }),
    Stage: resource('AWS::ApiGatewayV2::Stage', {
      ApiId: ref('Api'), StageName: '$default', AutoDeploy: true,
      DefaultRouteSettings: { ThrottlingBurstLimit: 5, ThrottlingRateLimit: 2 },
    }),
    InvokePermission: resource('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunction', FunctionName: ref('Bot'), Principal: 'apigateway.amazonaws.com',
      SourceArn: sub('arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/$default/POST/telegram'),
    }),
    HealthPermission: resource('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunction', FunctionName: ref('Bot'), Principal: 'apigateway.amazonaws.com',
      SourceArn: sub('arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/$default/GET/health'),
    }),
  },
  Outputs: {
    WebhookUrl: { Value: webhook },
    HealthUrl: { Value: sub('${Api.ApiEndpoint}/health') },
    FunctionName: { Value: ref('Bot') },
    WorkerFunctionName: { Value: ref('Worker') },
    ReportsTable: { Value: ref('Reports') },
    PhotosBucket: { Value: ref('Photos') },
  },
};

// The AWS CLI on Windows can read file:// using the system code page.
const json = JSON.stringify(template, null, 2).replace(/[^\x00-\x7F]/g, character => {
  return '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0');
});
writeFileSync(process.argv[2] || join(__dirname, 'terrasift.template.json'), json, 'ascii');
