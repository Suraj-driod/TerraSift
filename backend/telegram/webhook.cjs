const { createHmac, timingSafeEqual } = require('node:crypto');
const { telegram, tokenProvider } = require('./bot-api.cjs');
const OK = { statusCode: 200, body: 'OK' };

function webhookSecret(token) {
  return createHmac('sha256', token).update('terrasift-telegram-webhook-v1').digest('hex');
}

function authorized(header, expected) {
  const actual = Buffer.from(header || '');
  const target = Buffer.from(expected);
  return actual.length === target.length && timingSafeEqual(actual, target);
}

function createWebhook({ tokenProvider, telegram, enqueue, webhookUrl, maintenanceChat }) {
  return async function webhook(event) {
    try {
      if (event.routeKey === 'GET /health' && event.requestContext?.http?.method === 'GET') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ service: 'terrasift', status: 'ok' }),
        };
      }
      if (!event.requestContext && event.action === 'configureWebhook') {
        const url = webhookUrl || event.url;
        const token = await tokenProvider();
        const bot = telegram(token);
        const current = await bot.webhookInfo();
        if (current.url && current.url !== url && event.replaceExisting !== true) {
          return { configured: false, reason: 'This bot already has a different webhook.' };
        }
        await bot.setWebhook(url, webhookSecret(token));
        const [, info] = await Promise.all([bot.setCommands(maintenanceChat), bot.webhookInfo()]);
        return { configured: true, pendingUpdates: info.pending_update_count };
      }
      const header = Object.entries(event.headers || {}).find(([key]) => key.toLowerCase() === 'x-telegram-bot-api-secret-token')?.[1];
      if (!header || !/^[\da-f]{64}$/.test(header)) return { statusCode: 403, body: 'Forbidden' };
      const token = await tokenProvider();
      if (!authorized(header, webhookSecret(token))) return { statusCode: 403, body: 'Forbidden' };
      let update;
      try {
        const body = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : event.body;
        update = JSON.parse(body);
      } catch { return { statusCode: 400, body: 'Invalid JSON' }; }
      if ((update?.message || update?.callback_query) && Number.isSafeInteger(update.update_id)) {
        if (update.callback_query) update.receivedAt = Math.floor(Date.now() / 1000);
        await enqueue(update);
      }
      return OK;
    } catch (error) {
      console.error('TerraSift operation failed', error.name, error.safeCode || error.$metadata?.httpStatusCode || '');
      if (!event.requestContext) throw new Error('Webhook setup failed. Check the Lambda logs for the operation code.');
      return { statusCode: 500, body: 'Retry later' };
    }
  };
}

let webhookHandler;
exports.webhook = event => {
  if (!webhookHandler) {
    const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
    const lambda = new LambdaClient({ maxAttempts: 2 });
    webhookHandler = createWebhook({
      tokenProvider: tokenProvider(), telegram, webhookUrl: process.env.WEBHOOK_URL, maintenanceChat: process.env.MAINTENANCE_CHAT,
      enqueue: async update => {
        const response = await lambda.send(new InvokeCommand({
          FunctionName: process.env.WORKER, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify(update)),
        }));
        if (response.StatusCode !== 202) throw new Error('Worker did not accept the update');
      },
    });
  }
  return webhookHandler(event);
};
exports.createWebhook = createWebhook;
exports.webhookSecret = webhookSecret;
