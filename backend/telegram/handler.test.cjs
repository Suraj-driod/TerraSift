const assert = require('node:assert/strict');
const test = require('node:test');
const { createWebhook, webhookSecret } = require('./webhook.cjs');
const { createWorker, classify } = require('./handler.cjs');

function fixture(existingWebhook = '') {
  const records = new Map();
  const sent = [];
  const photos = [];
  const configured = [];
  const pointers = new Map();
  const edits = [];
  const token = '123:demo_token';
  const bot = {
    send: async (chat, text, buttons) => sent.push({ chat, text, buttons }),
    photo: async (chat, file, text, buttons) => sent.push({ chat, file, text, buttons }),
    document: async (chat, bytes, filename) => sent.push({ chat, bytes, filename, text: '' }),
    answer: async () => {},
    edit: async (message, text, buttons) => edits.push({ message, text, buttons }),
    downloadPhoto: async id => Buffer.from(id),
    username: async () => 'TerraSiftDemoBot',
    voice: async (chat, bytes) => sent.push({ chat, text: bytes.toString() }),
    webhookInfo: async () => ({ url: existingWebhook, pending_update_count: 0 }),
    setWebhook: async (url, secret) => { configured.push({ url, secret }); existingWebhook = url; },
    setCommands: async () => {},
  };
  const aws = {
    token: async () => token,
    get: async id => records.get(id),
    create: async report => { records.set(report.id, report); return true; },
    mark: async (id, field) => { records.get(id)[field] = true; },
    setLocation: async (id, location) => { records.get(id).location = location; return true; },
    setStatus: async (id, status, order, history) => {
      const report = records.get(id);
      Object.assign(report, { status, statusUpdate: order, history: [...(report.history || []), history] });
      return true;
    },
    markStatusNotified: async (id, order) => { records.get(id).statusNotified = order; },
    savePending: async (chat, id) => pointers.set(chat, id),
    pending: async chat => records.get(pointers.get(chat)),
    recent: async chat => [...records.values()].filter(report => report.chat === chat && report.status !== 'awaiting_location'),
    finishDraft: async (id, location, order) => {
      const report = records.get(id);
      if (report.status !== 'awaiting_location' && report.locationUpdate !== order) return false;
      Object.assign(report, { status: 'open', location, locationUpdate: order });
      return true;
    },
    savePhoto: async (key, bytes) => photos.push({ key, bytes }),
    loadPhoto: async key => photos.find(photo => photo.key === key)?.bytes,
    labels: async () => ['Plastic Bottle'],
    speech: async text => Buffer.from(text),
  };
  const worker = createWorker({ aws, telegram: () => bot, maintenanceChat: '-99' });
  const handler = createWebhook({ tokenProvider: aws.token, telegram: () => bot, enqueue: worker });
  const message = (id, content, chat = 10) => handler({
    requestContext: {}, headers: { 'X-Telegram-Bot-Api-Secret-Token': webhookSecret(token) },
    body: JSON.stringify({ update_id: id, message: {
      chat: { id: chat, type: chat < 0 ? 'supergroup' : 'private' }, date: 1700000000, ...content,
    } }),
  });
  const callback = (id, data, chat = -99, photo = true) => worker({ update_id: id, receivedAt: 1700000000, callback_query: {
    id: String(id), data, message: { chat: { id: chat, type: chat < 0 ? 'supergroup' : 'private' }, date: 1700000000, ...(photo && { photo: [{}] }) },
  } });
  return { records, sent, photos, configured, handler, message, token, callback, edits };
}

test('the webhook rejects an invalid secret', async () => {
  const { handler } = fixture();
  assert.equal((await handler({ requestContext: {}, headers: { 'x-telegram-bot-api-secret-token': '0'.repeat(64) } })).statusCode, 403);
});

test('health responds without credentials or enqueuing an event', async () => {
  const handler = createWebhook({});
  const response = await handler({ routeKey: 'GET /health', requestContext: { http: { method: 'GET' } } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { service: 'terrasift', status: 'ok' });
});

test('the webhook hands a verified Telegram update to the worker', async () => {
  const token = '123:demo_token';
  const update = { update_id: 50, message: { text: 'Overflowing bin' } };
  const accepted = [];
  const handler = createWebhook({ tokenProvider: async () => token, enqueue: async event => accepted.push(event) });
  const response = await handler({ requestContext: {}, headers: { 'x-telegram-bot-api-secret-token': webhookSecret(token) }, body: JSON.stringify(update) });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(accepted, [update]);
});

test('a text report confirms once and alerts maintenance once when Telegram retries', async () => {
  const { message, records, sent } = fixture();
  assert.equal((await message(12, { text: 'Overflowing bin | Hostel gate' })).statusCode, 200);
  await message(12, { text: 'Overflowing bin | Hostel gate' });
  assert.equal(records.size, 1);
  assert.equal(records.get('WTA-00000C').location, 'Hostel gate');
  assert.deepEqual(sent.map(item => item.chat), ['-99', '10']);
});

test('photo reports store the highest resolution file and use conservative waste labels', async () => {
  const { message, photos, records } = fixture();
  await message(20, { photo: [{ file_id: 'small' }, { file_id: 'large' }] });
  assert.deepEqual(photos, [{ key: 'photos/WTA-00000K.jpg', bytes: Buffer.from('large') }]);
  assert.equal(records.get('WTA-00000K').wasteType, 'Plastic (AI estimate)');
  assert.equal(records.get('WTA-00000K').status, 'awaiting_location');
  assert.equal(classify(['Bottle', 'Outdoors']), 'Needs review');
  assert.equal(classify(['Glass Bottle', 'Cardboard']), 'Mixed materials (AI estimate)');
});

test('maintenance buttons update the group card, notify the reporter and reject another group', async () => {
  const { message, records, sent, callback, edits } = fixture();
  await message(30, { text: 'Litter | Near library' });
  const id = 'WTA-00000U';
  await callback(31, `team:resolved:${id}`, -100);
  assert.equal(records.get(id).status, 'open');
  await message(32, { text: `/status ${id}` }, 11);
  assert.match(sent.at(-1).text, /Report not found/);
  await callback(33, `team:in_progress:${id}`);
  await callback(33, `team:in_progress:${id}`);
  assert.equal(records.get(id).history.length, 1);
  assert.equal(sent.filter(item => item.text.includes('Status Update')).length, 1);
  await callback(34, `team:resolved:${id}`);
  assert.deepEqual(edits.at(-1).buttons.inline_keyboard, []);
  assert.match(sent.at(-1).text, /Resolved/);
  await message(35, { text: `/voice ${id}` });
  assert.match(sent.at(-1).text, /Resolved/);
});

test('a native location pin can update a report from the owner', async () => {
  const { message, records, sent } = fixture();
  await message(40, { text: 'Illegal dumping' });
  await message(41, { location: { latitude: 18.45, longitude: 73.82 } });
  assert.equal(records.get('WTA-000014').location, '18.450000, 73.820000');
  assert.match(sent.at(-2).text, /maps.google.com/);
});

test('skipping the pin dispatches a photo card and finished reports appear in /myreports', async () => {
  const { message, sent, callback } = fixture();
  await message(60, { photo: [{ file_id: 'photo-from-telegram' }] });
  await callback(61, 'location:skip:WTA-00001O', 10, false);
  const card = sent.find(item => item.chat === '-99');
  assert.equal(card.file, 'photo-from-telegram');
  assert.equal(card.buttons.inline_keyboard[0][1].callback_data, 'team:resolved:WTA-00001O');
  assert.match(sent.at(-1).text, /Created & Dispatched/);
  await callback(62, 'team:photo:WTA-00001O', -100);
  assert.equal(sent.at(-1).filename, undefined);
  await callback(63, 'team:photo:WTA-00001O');
  assert.equal(sent.at(-1).filename, 'WTA-00001O.jpg');
  await message(62, { text: '/myreports' });
  assert.match(sent.at(-1).text, /Recent Reports \(1\)/);
});

test('a typed landmark completes a draft and earlier TS reports remain accessible', async () => {
  const { message, callback, records, sent } = fixture();
  await message(70, { text: 'Overflowing dustbin' });
  await callback(71, 'location:landmark:WTA-00001Y', 10, false);
  assert.match(sent.at(-1).text, /Landmark \/ Address/);
  await message(72, { text: 'Near the main gate' });
  assert.equal(records.get('WTA-00001Y').location, 'Near the main gate');
  records.set('TS-25', { id: 'TS-25', chat: '10', status: 'open', wasteType: 'Needs review', createdAt: '2026-12-14T12:00:00.000Z' });
  await message(73, { text: '/status TS-25' });
  assert.match(sent.at(-1).text, /Report Status: TS-25/);
  await message(74, { text: '/myreports' });
  assert.match(sent.at(-1).text, /TS-25/);
});

test('menu commands let reporters select a report for its timeline or voice summary', async () => {
  const { message, callback, sent } = fixture();
  await message(80, { text: 'Overflowing bin | Main gate' });
  const id = 'WTA-000028';
  await message(81, { text: '/status' });
  let selection = sent.at(-1).buttons.inline_keyboard[0][0].callback_data;
  assert.equal(selection, `report:status:${id}`);
  await callback(82, selection, 11, false);
  assert.match(sent.at(-1).text, /Report not found/);
  await callback(83, selection, 10, false);
  assert.match(sent.at(-1).text, /Report Status: WTA-000028/);
  await message(84, { text: '/voice' });
  selection = sent.at(-1).buttons.inline_keyboard[0][0].callback_data;
  assert.equal(selection, `report:voice:${id}`);
  await callback(85, selection, 10, false);
  assert.match(sent.at(-1).text, /Waste type: Overflowing bin/);
  await message(86, { text: '/teamhelp@TerraSiftDemoBot' }, -99);
  assert.match(sent.at(-1).text, /Full-Size Photo/);
});

test('webhook setup preserves an existing integration unless replacing is authorized', async () => {
  const { handler, configured, token } = fixture('https://example.com/old');
  const request = { action: 'configureWebhook', url: 'https://example.com/new' };
  assert.equal((await handler(request)).configured, false);
  assert.equal(configured.length, 0);
  assert.equal((await handler({ ...request, replaceExisting: true })).configured, true);
  assert.deepEqual(configured, [{ url: request.url, secret: webhookSecret(token) }]);
});
