const statusLabels = {
  awaiting_location: '📍 Awaiting location',
  open: '🔴 Open',
  assigned: '👷 Assigned to Team',
  in_progress: '🚧 In Progress',
  resolved: '✅ Resolved',
};
const reportId = /^(?:TS-\d{1,20}|WTA-[A-Z0-9]{6,12})$/;
const guide = '📖 TerraSift User Guide\n\n📸 Send a clear photo of the waste area, or describe the issue in text.\n\n📍 Share a map pin, type a landmark, or tap Skip Location when prompted.\n\n📋 Use /myreports to find your reports, /status to view a timeline, or /voice to hear an update.\n\n🌱 Take photos from a safe spot and keep people’s faces and private details out of the frame.';
const teamGuide = '🧹 TerraSift Maintenance\n\nTap In Progress when cleanup is underway and Resolved when it is complete. TerraSift updates the card and messages the reporter.\n\nTap Full-Size Photo to download the stored image. To update a report by ID, use /setstatus WTA-ABC123 in_progress or /setstatus WTA-ABC123 resolved.';
const button = (text, callback_data) => ({ text, callback_data });
const keyboard = (...inline_keyboard) => ({ inline_keyboard });
const reportButtons = (reports, action) => keyboard(...reports.map(report => [button(`${report.id} · ${statusLabels[report.status]}`, `report:${action}:${report.id}`)]));

function classify(labels) {
  const names = new Set(labels.map(name => name.toLowerCase()));
  const materials = [
    ['Plastic', ['plastic', 'plastic bottle', 'plastic bag']], ['Paper', ['paper', 'cardboard', 'newspaper']],
    ['Metal', ['metal', 'tin can', 'aluminum can']], ['Glass', ['glass bottle', 'glass jar']], ['Organic', ['food waste', 'compost']],
  ].filter(([, candidates]) => candidates.some(name => names.has(name)));
  if (materials.length > 1) return 'Mixed materials (AI estimate)';
  if (materials.length === 1) return `${materials[0][0]} (AI estimate)`;
  return ['garbage', 'trash', 'waste', 'litter', 'rubbish'].some(name => names.has(name)) ? 'General waste (AI estimate)' : 'Needs review';
}

function assess(description, detected) {
  const input = [description, ...detected].join(' ');
  const high = /\boverflow\w*\b|\billegal dumping\b|\bopen dumping\b|\bblocked (road|entrance|drain)\b|\bsharp (glass|metal)\b/i.test(input);
  let type = classify(detected);
  if (/\boverflow\w*\b|\bfull (bin|dustbin)\b/i.test(input)) type = 'Overflowing bin';
  else if (/\b(illegal|open) dumping\b|\bstreet garbage\b/i.test(input)) type = 'Open dumping / street garbage';
  return { wasteType: type, priority: high ? 'High' : 'Medium' };
}

function date(iso, includeTime = false) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', ...(includeTime && { timeStyle: 'short' }) }).format(new Date(iso));
}

function displayLocation(location) {
  if (!location) return 'Not provided';
  const coordinates = location.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/);
  return coordinates ? `https://maps.google.com/?q=${coordinates[1]},${coordinates[2]}` : location;
}

const priority = report => `${report.priority === 'High' ? '🔴' : '🟡'} ${report.priority || 'Medium'}`;
function reportDetails(report) {
  return `🗑 Waste Type: ${report.wasteType}\n⚡ Priority: ${priority(report)}\n📍 Location: ${displayLocation(report.location)}\n📌 Status: ${statusLabels[report.status]}`;
}

function statusCard(report) {
  const history = [`• ${date(report.createdAt, true)} — ${statusLabels.open}`];
  for (const item of report.history || []) {
    const [iso, status] = item.split('|');
    history.push(`• ${date(iso, true)} — ${statusLabels[status]}`);
  }
  if (!report.history?.length && report.status !== 'open') history.push(`• ${statusLabels[report.status]}`);
  return `📋 Report Status: ${report.id}\n\n${reportDetails(report)}\n🕒 Reported: ${date(report.createdAt, true)}\n\nTimeline\n${history.slice(-12).join('\n')}\n\nStatus updates are sent as maintenance progresses.`;
}

function teamCard(report) {
  return `🚨 NEW WASTE REPORT\n#${report.id}\n\n${reportDetails(report)}\n👤 Reporter: ${report.reporter || 'Telegram user'}` +
    (report.description ? `\n📝 Details: ${report.description.slice(0, 240)}` : '') +
    (report.status !== 'resolved' ? '\n\n👇 Tap below to dispatch or resolve.' : '');
}

function teamButtons(report) {
  const rows = [];
  if (report.status !== 'resolved') rows.push([
    button('🚧 In Progress', `team:in_progress:${report.id}`), button('✅ Resolved', `team:resolved:${report.id}`),
  ]);
  if (report.photoKey) rows.push([button('📎 Full-Size Photo', `team:photo:${report.id}`)]);
  return keyboard(...rows);
}

function statusUpdate(report) {
  const note = report.status === 'resolved' ? '🌱 Thank you for keeping our city clean and green!' :
    report.status === 'in_progress' ? 'A crew is being dispatched to handle the cleanup.' : '';
  return `📢 Status Update on your Report\n#${report.id}\n\nStatus is now: ${statusLabels[report.status]}\nWaste Type: ${report.wasteType}\nUpdated by Civic Maintenance Team.${note && `\n\n${note}`}`;
}

function createWorker({ aws, telegram, maintenanceChat = '' }) {
  async function showReport(bot, chat, report, action) {
    if (report?.chat !== chat) { await bot.send(chat, '⚠️ Report not found. Check the ID in your confirmation.'); return; }
    if (action === 'voice') {
      await bot.voice(chat, await aws.speech(`${report.id}. ${statusLabels[report.status]}. Waste type: ${report.wasteType}. Priority: ${report.priority || 'Medium'}.`));
    } else await bot.send(chat, statusCard(report));
  }

  async function showRecent(bot, chat, action) {
    const reports = await aws.recent(chat);
    if (!reports.length) {
      await bot.send(chat, '📋 Your Recent Reports\n\nSend a waste photo or description to create your first report.');
      return;
    }
    const heading = action === 'voice' ? '🔊 Choose a report to hear its status' : `📋 Your Recent Reports (${reports.length})`;
    const list = reports.map(report => `• ${report.id} — ${statusLabels[report.status]} (${report.wasteType}, ${date(report.createdAt)})`).join('\n');
    await bot.send(chat, `${heading}\n\n${list}\n\nTap a report below.`, reportButtons(reports, action));
  }

  async function publish(report, bot) {
    const { id, chat } = report;
    let dispatched = report.teamNotified;
    if (maintenanceChat && !dispatched) {
      const card = teamCard(report);
      const buttons = teamButtons(report);
      if (report.telegramPhoto) {
        try { await bot.photo(maintenanceChat, report.telegramPhoto, card, buttons); }
        catch (error) {
          if (error.safeCode !== 'sendPhoto:400') throw error;
          await bot.send(maintenanceChat, card, buttons);
        }
      } else await bot.send(maintenanceChat, card, buttons);
      await aws.mark(id, 'teamNotified');
      dispatched = true;
    }
    if (!report.confirmed) {
      await bot.send(chat, [
        dispatched ? '✅ Report Created & Dispatched!' : '✅ Report Created!',
        `🆔 Report ID: ${id}\n${reportDetails(report)}`,
        dispatched ? 'Civic maintenance teams have been alerted! Check progress anytime with /myreports.' : 'Check progress anytime with /myreports.',
      ].join('\n\n'));
      await aws.mark(id, 'confirmed');
    }
  }

  async function finish(report, location, order, bot) {
    if (!await aws.finishDraft(report.id, location, order)) return;
    await publish({ ...report, location, status: 'open' }, bot);
  }

  async function updateStatus(id, status, order, time, bot, message) {
    const report = await aws.get(id);
    if (!report || report.status === 'awaiting_location') return;
    const retry = report.statusUpdate === order;
    if (report.status === 'resolved' && status === 'in_progress' && message) return;
    if (!retry && (report.status === status || !await aws.setStatus(id, status, order, `${time}|${status}`))) return;
    const updated = { ...report, status };
    if (report.statusNotified !== order) {
      await bot.send(report.chat, statusUpdate(updated));
      await aws.markStatusNotified(id, order);
    }
    if (message) await bot.edit(message, teamCard(updated), teamButtons(updated));
    else await bot.send(maintenanceChat, `📌 ${id} — ${statusLabels[status]}`);
  }

  async function process(update, bot) {
    const callback = update.callback_query;
    const message = callback?.message || update.message;
    if (!message?.chat || !Number.isSafeInteger(update.update_id) || (!callback && message.from?.is_bot)) return;
    const chat = String(message.chat.id);
    const seconds = update.receivedAt ?? message.date;
    const order = `${seconds}${String(update.update_id).padStart(12, '0')}`;
    const time = new Date(seconds * 1000).toISOString();
    if (callback) {
      const [scope, action, id] = (callback.data || '').split(':');
      await bot.answer(callback.id);
      if (!reportId.test(id || '')) return;
      if (scope === 'report' && message.chat.type === 'private' && ['status', 'voice'].includes(action)) {
        await showReport(bot, chat, await aws.get(id), action);
      } else if (scope === 'team' && chat === maintenanceChat) {
        if (['in_progress', 'resolved'].includes(action)) await updateStatus(id, action, order, time, bot, message);
        if (action === 'photo') {
          const report = await aws.get(id);
          if (!report?.photoKey || report.status === 'awaiting_location') return;
          const photo = await aws.loadPhoto(report.photoKey);
          if (photo) await bot.document(chat, photo, `${id}.jpg`);
          else await bot.send(chat, `📎 The stored photo for ${id} has expired.`);
        }
      } else if (scope === 'location' && message.chat.type === 'private') {
        const report = await aws.get(id);
        if (report?.chat !== chat) return;
        if (action === 'skip') await finish(report, '', order, bot);
        if (action === 'landmark' && report.status === 'awaiting_location') {
          await bot.send(chat, `📍 Landmark / Address\n\nType the street, area or nearby landmark for ${id}.\nExample: Near City Hospital Main Gate`);
        }
      }
      return;
    }

    const text = message.text?.trim() || '';
    const [rawCommand, ...args] = text.split(/\s+/);
    const [command, targetBot] = rawCommand.toLowerCase().split('@');
    if (targetBot && command.startsWith('/') && targetBot !== (await bot.username()).toLowerCase()) return;
    const send = (body, buttons) => bot.send(chat, body, buttons);
    const idArg = (args[0] || '').toUpperCase();
    if (['group', 'supergroup'].includes(message.chat.type) && command === '/teamid') {
      await send(`Maintenance chat ID: ${chat}`);
      return;
    }
    if (chat === maintenanceChat && command === '/teamhelp') { await send(teamGuide); return; }
    if (chat === maintenanceChat && command === '/setstatus') {
      const status = args[1]?.toLowerCase();
      if (reportId.test(idArg) && status !== 'awaiting_location' && Object.hasOwn(statusLabels, status)) await updateStatus(idArg, status, order, time, bot);
      else await send('Use /setstatus WTA-ABC123 in_progress or resolved.');
      return;
    }
    if (message.chat.type !== 'private') return;
    if (command === '/start') { await send(`🌱 Welcome to TerraSift!\n\n${guide}`); return; }
    if (['/help', '/guide'].includes(command)) { await send(guide); return; }
    if (command === '/myreports') {
      await showRecent(bot, chat, 'status');
      return;
    }
    if (['/status', '/voice'].includes(command)) {
      const action = command.slice(1);
      if (!idArg) await showRecent(bot, chat, action);
      else await showReport(bot, chat, reportId.test(idArg) && await aws.get(idArg), action);
      return;
    }
    if (command === '/location') {
      if (!idArg) { await send(`⚠️ Please provide a report ID. Example: ${command} WTA-ABC123`); return; }
      const report = reportId.test(idArg) && await aws.get(idArg);
      if (report?.chat !== chat) { await send('⚠️ Report not found. Check the ID in your confirmation.'); return; }
      const location = args.slice(1).join(' ').slice(0, 300);
      if (!location) { await send(`Use /location ${idArg} Hostel main gate.`); return; }
      if (report.status === 'awaiting_location') await finish(report, location, order, bot);
      else if (await aws.setLocation(report.id, location, order)) {
        await send(statusCard({ ...report, location }));
        if (maintenanceChat) await bot.send(maintenanceChat, `📍 ${report.id} location updated: ${displayLocation(location)}`);
      }
      return;
    }
    if (command.startsWith('/')) { await send('Use /help for TerraSift’s reporting guide.'); return; }
    const photo = message.photo?.at(-1);
    const replyText = message.reply_to_message?.text || '';
    if (message.location || (text && !photo && !text.includes('|'))) {
      const replyId = replyText.match(/\b(?:TS-\d{1,20}|WTA-[A-Z0-9]{6,12})\b/)?.[0];
      const target = replyId ? await aws.get(replyId) : await aws.pending(chat);
      if (target?.chat === chat && (target.status === 'awaiting_location' || target.locationUpdate === order)) {
        const pin = message.location;
        const location = pin ? `${pin.latitude.toFixed(6)}, ${pin.longitude.toFixed(6)}` : text.slice(0, 300);
        await finish(target, location, order, bot);
        return;
      }
      if (message.location && target?.chat === chat && replyId) {
        const location = `${message.location.latitude.toFixed(6)}, ${message.location.longitude.toFixed(6)}`;
        if (await aws.setLocation(target.id, location, order)) {
          await send(statusCard({ ...target, location }));
          if (maintenanceChat) await bot.send(maintenanceChat, `📍 ${target.id} location updated: ${displayLocation(location)}`);
        }
        return;
      }
      if (message.location) { await send('📍 Send a waste photo or description first, then share the map pin.'); return; }
    }
    if (!photo && !text) { await send('📸 Send a waste photo or a text description.'); return; }
    if (photo?.file_size > 5 * 1024 * 1024) { await send('Please send a photo under 5 MB.'); return; }
    const id = `WTA-${update.update_id.toString(36).toUpperCase().padStart(6, '0')}`;
    let report = await aws.get(id);
    if (report && report.chat !== chat) return;
    if (!report) {
      const content = (message.caption || text).trim();
      const split = content.indexOf('|');
      const description = (split < 0 ? content : content.slice(0, split)).trim().slice(0, 1500);
      const location = (split < 0 ? '' : content.slice(split + 1)).trim().slice(0, 300);
      const reporter = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ').slice(0, 100) || 'Telegram user';
      report = { id, chat, reporter, description, location, status: location ? 'open' : 'awaiting_location', createdAt: new Date(message.date * 1000).toISOString() };
      let detected = [];
      if (photo) {
        await send('📸 Photo received! Analyzing waste type with AI…');
        const bytes = await bot.downloadPhoto(photo.file_id);
        if (!bytes) { await send('Please send a JPEG photo under 5 MB.'); return; }
        report.photoKey = `photos/${id}.jpg`;
        report.telegramPhoto = photo.file_id;
        await aws.savePhoto(report.photoKey, bytes);
        try { detected = await aws.labels(report.photoKey); }
        catch (error) {
          if (!['AccessDeniedException', 'InvalidImageFormatException', 'InvalidS3ObjectException'].includes(error.name)) throw error;
          console.warn('TerraSift image classification unavailable', error.name);
        }
      }
      Object.assign(report, assess(description, detected), { detected: detected.slice(0, 6).join(', ') });
      if (!await aws.create(report)) report = await aws.get(id);
    }
    if (report.status === 'awaiting_location') {
      await aws.savePending(chat, id, order);
      if (report.prompted) return;
      const heading = photo ? '🤖 AI Analysis Complete!' : '📝 Waste Report Draft';
      await send(`${heading}\n\n🆔 Report ID: ${id}\n🗑 Waste Type: ${report.wasteType}\n⚡ Priority: ${priority(report)}${report.detected ? `\n🔍 Detected: ${report.detected}` : ''}\n\n📍 Share a map pin using the paperclip → Location, type a landmark, or skip.`, keyboard([
        button('📍 Landmark / Address', `location:landmark:${id}`), button('⏭ Skip Location', `location:skip:${id}`),
      ]));
      await aws.mark(id, 'prompted');
      return;
    }
    if (photo && !report.confirmed) await send(`🤖 AI Analysis Complete!\n\n🆔 Report ID: ${id}\n🗑 Waste Type: ${report.wasteType}\n⚡ Priority: ${priority(report)}${report.detected ? `\n🔍 Detected: ${report.detected}` : ''}`);
    await publish(report, bot);
  }

  return async function worker(update) {
    try { await process(update, telegram(await aws.token())); }
    catch (error) {
      console.error('TerraSift report processing failed', error.name, error.safeCode || error.$metadata?.httpStatusCode || '');
      throw new Error('TerraSift report processing failed');
    }
  };
}

module.exports = { createWorker, classify };
