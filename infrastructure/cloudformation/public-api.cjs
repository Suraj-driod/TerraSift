const fs = require("node:fs");
const path = require("node:path");
const sub = (value) => ({ "Fn::Sub": value });
const ref = (Ref) => ({ Ref });
const arn = (name) => ({ "Fn::GetAtt": [name, "Arn"] });
const resource = (Type, Properties) => ({ Type, Properties });
const allow = (Action, Resource) => ({ Effect: "Allow", Action, Resource });
const resources = {
  Logs: resource("AWS::Logs::LogGroup", {
    LogGroupName: sub("/aws/lambda/${AWS::StackName}"),
    RetentionInDays: 7,
  }),
  Role: resource("AWS::IAM::Role", {
    AssumeRolePolicyDocument: {
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { Service: "lambda.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      ],
    },
    Policies: [
      {
        PolicyName: "ReadPublicReports",
        PolicyDocument: {
          Version: "2012-10-17",
          Statement: [
            allow(
              "dynamodb:Scan",
              sub(
                "arn:${AWS::Partition}:dynamodb:${AWS::Region}:${AWS::AccountId}:table/${TableName}",
              ),
            ),
            allow(
              ["logs:CreateLogStream", "logs:PutLogEvents"],
              sub(
                "arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${AWS::StackName}:log-stream:*",
              ),
            ),
          ],
        },
      },
    ],
  }),
  Reader: {
    ...resource("AWS::Lambda::Function", {
      FunctionName: ref("AWS::StackName"),
      Runtime: "nodejs24.x",
      Handler: "index.handler",
      Timeout: 25,
      MemorySize: 192,
      Environment: { Variables: { TABLE: ref("TableName") } },
      Role: arn("Role"),
      Code: {
        ZipFile: fs.readFileSync(
          path.join(__dirname, "../../backend/public-api/index.cjs"),
          "utf8",
        ),
      },
    }),
    DependsOn: "Logs",
  },
  Integration: resource("AWS::ApiGatewayV2::Integration", {
    ApiId: ref("ApiId"),
    IntegrationType: "AWS_PROXY",
    IntegrationUri: arn("Reader"),
    PayloadFormatVersion: "2.0",
  }),
};
for (const [name, route] of Object.entries({
  Reports: "reports",
  Detail: "reports/{id}",
  Stats: "stats",
})) {
  resources[name + "Route"] = resource("AWS::ApiGatewayV2::Route", {
    ApiId: ref("ApiId"),
    RouteKey: "GET /" + route,
    Target: sub("integrations/${Integration}"),
  });
  resources[name + "Permission"] = resource("AWS::Lambda::Permission", {
    FunctionName: ref("Reader"),
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: sub(
      "arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${ApiId}/$default/GET/" +
        route.replace("{id}", "*"),
    ),
  });
}
fs.writeFileSync(
  process.argv[2],
  JSON.stringify(
    {
      AWSTemplateFormatVersion: "2010-09-09",
      Description: "Read-only companion to the TerraSift Telegram stack",
      Parameters: { ApiId: { Type: "String" }, TableName: { Type: "String" } },
      Resources: resources,
    },
    null,
    2,
  ),
);
