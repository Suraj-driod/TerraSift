// Runs only during setup in a temporary IAM-invoked Lambda.
const { SSMClient, GetParameterCommand } = require("@aws-sdk/client-ssm");
exports.handler = async () => {
  const result = await new SSMClient({}).send(
    new GetParameterCommand({
      Name: process.env.TOKEN_PARAMETER,
      WithDecryption: true,
    }),
  );
  const token = result.Parameter.Value;
  async function call(method) {
    const response = await fetch(
      "https://api.telegram.org/bot" + token + "/" + method,
      { signal: AbortSignal.timeout(6000) },
    );
    if (!response.ok) throw new Error("Telegram verification failed");
    return (await response.json()).result;
  }
  const me = await call("getMe");
  const info = await call("getWebhookInfo");
  return {
    username: me.username,
    webhookMatches: info.url === process.env.EXPECTED_URL,
  };
};
