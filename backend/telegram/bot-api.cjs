function telegram(token) {
  async function call(method, body) {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', signal: AbortSignal.timeout(6500),
      ...(body instanceof FormData ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      const error = new Error('Telegram API request failed');
      error.safeCode = `${method}:${response.status}`;
      throw error;
    }
    return result.result;
  }
  return {
    send: (chat_id, text, reply_markup) => call('sendMessage', { chat_id, text, reply_markup, link_preview_options: { is_disabled: true } }),
    photo: (chat_id, photo, caption, reply_markup) => call('sendPhoto', { chat_id, photo, caption, reply_markup }),
    async document(chat, bytes, filename) {
      const form = new FormData();
      form.set('chat_id', chat);
      form.set('document', new Blob([bytes], { type: 'image/jpeg' }), filename);
      await call('sendDocument', form);
    },
    async answer(callback_query_id, text) {
      try { await call('answerCallbackQuery', { callback_query_id, text }); }
      catch (error) { if (error.safeCode !== 'answerCallbackQuery:400') throw error; }
    },
    async edit(message, text, reply_markup) {
      const method = message.photo ? 'editMessageCaption' : 'editMessageText';
      try {
        await call(method, { chat_id: message.chat.id, message_id: message.message_id, reply_markup,
          ...(message.photo ? { caption: text } : { text, link_preview_options: { is_disabled: true } }),
        });
      } catch (error) {
        if (error.safeCode !== `${method}:400`) throw error;
      }
    },
    username: async () => (await call('getMe')).username,
    webhookInfo: () => call('getWebhookInfo'),
    setWebhook: (url, secret_token) => call('setWebhook', { url, secret_token, max_connections: 1, allowed_updates: ['message', 'callback_query'] }),
    setCommands: maintenanceChat => Promise.all([
      call('setMyCommands', {
        scope: { type: 'all_private_chats' },
        commands: [
          { command: 'start', description: '📸 Start reporting waste' },
          { command: 'myreports', description: '📋 View your recent waste reports' },
          { command: 'status', description: '📍 Choose a report and check its status' },
          { command: 'help', description: '📖 User guide and reporting tips' },
          { command: 'voice', description: '🔊 Hear a report status' },
        ],
      }),
      call('setChatMenuButton', { menu_button: { type: 'commands' } }),
      ...(maintenanceChat ? [call('setMyCommands', {
        scope: { type: 'chat', chat_id: maintenanceChat },
        commands: [
          { command: 'teamhelp', description: '🧹 How to handle waste reports' },
          { command: 'setstatus', description: '🚧 Update a report by ID' },
          { command: 'teamid', description: '📋 Show the maintenance group ID' },
        ],
      })] : []),
    ]),
    async downloadPhoto(file_id) {
      const { file_path, file_size } = await call('getFile', { file_id });
      if (file_size > 5 * 1024 * 1024) return null;
      const response = await fetch(`https://api.telegram.org/file/bot${token}/${file_path}`, { signal: AbortSignal.timeout(6500) });
      if (!response.ok) throw new Error('Telegram file download failed');
      const bytes = Buffer.from(await response.arrayBuffer());
      return bytes.length <= 5 * 1024 * 1024 && bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : null;
    },
    async voice(chat, bytes) {
      const form = new FormData();
      form.set('chat_id', chat);
      form.set('voice', new Blob([bytes], { type: 'audio/mpeg' }), 'status.mp3');
      await call('sendVoice', form);
    },
  };
}

function tokenProvider() {
  const { SSMClient, GetParameterCommand } = require('@aws-sdk/client-ssm');
  const ssm = new SSMClient({ maxAttempts: 2 });
  let cachedToken;
  let expires = 0;
  return async () => {
    if (Date.now() >= expires) {
      const response = await ssm.send(new GetParameterCommand({ Name: process.env.TOKEN_PARAMETER, WithDecryption: true }));
      const value = response.Parameter.Value;
      if (!/^\d+:[\w-]+$/.test(value)) throw new Error('Invalid bot token');
      cachedToken = value;
      expires = Date.now() + 60_000;
    }
    return cachedToken;
  };
}

module.exports = { telegram, tokenProvider };
