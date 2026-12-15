const { telegram, tokenProvider } = require('./bot-api.cjs');
const { createWorker, classify } = require('./report-flow.cjs');

function awsServices() {
  const { DynamoDBClient, GetItemCommand, PutItemCommand, QueryCommand, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
  const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
  const { RekognitionClient, DetectLabelsCommand } = require('@aws-sdk/client-rekognition');
  const { PollyClient, SynthesizeSpeechCommand } = require('@aws-sdk/client-polly');
  const db = new DynamoDBClient({ maxAttempts: 2 });
  const s3 = new S3Client({ maxAttempts: 2 });
  const rekognition = new RekognitionClient({ maxAttempts: 2 });
  const polly = new PollyClient({ maxAttempts: 2 });
  const { TABLE, BUCKET } = process.env;
  async function conditional(command) {
    try { await db.send(command); return true; }
    catch (error) { if (error.name === 'ConditionalCheckFailedException') return false; throw error; }
  }
  const key = id => ({ TableName: TABLE, Key: { id: { S: id } } });
  function decode(item) {
    return Object.fromEntries(Object.entries(item).map(([name, attr]) => [name, attr.S ?? attr.BOOL ?? attr.N ?? attr.L?.map(entry => entry.S)]));
  }
  async function get(id) {
    const { Item } = await db.send(new GetItemCommand({ ...key(id), ConsistentRead: true }));
    return Item && decode(Item);
  }
  async function updateField(id, field, value, orderField, order) {
    return conditional(new UpdateItemCommand({
      ...key(id), UpdateExpression: 'SET #field = :value, #order = :order',
      ConditionExpression: 'attribute_exists(id) AND (attribute_not_exists(#order) OR #order <= :order)',
      ExpressionAttributeNames: { '#field': field, '#order': orderField },
      ExpressionAttributeValues: { ':value': { S: value }, ':order': { N: String(order) } },
    }));
  }
  return {
    token: tokenProvider(),
    get,
    async recent(chat) {
      const reports = [];
      let start;
      do {
        const response = await db.send(new QueryCommand({
          TableName: TABLE, IndexName: 'ReporterReports', KeyConditionExpression: '#chat = :chat',
          FilterExpression: '#state <> :draft', ExpressionAttributeNames: { '#chat': 'chat', '#state': 'status' },
          ExpressionAttributeValues: { ':chat': { S: chat }, ':draft': { S: 'awaiting_location' } },
          ScanIndexForward: false, Limit: 12, ExclusiveStartKey: start,
        }));
        reports.push(...(response.Items || []).map(decode));
        start = response.LastEvaluatedKey;
      } while (start && reports.length < 8);
      return reports.slice(0, 8);
    },
    async pending(chat) {
      const pointer = await get(`DRAFT#${chat}`);
      return pointer ? get(pointer.reportId) : undefined;
    },
    savePending: (chat, id, order) => conditional(new PutItemCommand({
      TableName: TABLE, Item: { id: { S: `DRAFT#${chat}` }, reportId: { S: id }, eventOrder: { N: order } },
      ConditionExpression: 'attribute_not_exists(eventOrder) OR eventOrder <= :order',
      ExpressionAttributeValues: { ':order': { N: order } },
    })),
    finishDraft: (id, location, order) => conditional(new UpdateItemCommand({
      ...key(id), UpdateExpression: 'SET #state = :open, #place = :place, locationUpdate = :order',
      ConditionExpression: '#state = :draft OR (#state = :open AND locationUpdate = :order)',
      ExpressionAttributeNames: { '#state': 'status', '#place': 'location' },
      ExpressionAttributeValues: { ':place': { S: location }, ':order': { N: order }, ':draft': { S: 'awaiting_location' }, ':open': { S: 'open' } },
    })),
    create: report => conditional(new PutItemCommand({
      TableName: TABLE, ConditionExpression: 'attribute_not_exists(id)',
      Item: Object.fromEntries(Object.entries(report).map(([name, value]) => [name, { S: value }])),
    })),
    mark: (id, field) => db.send(new UpdateItemCommand({
      ...key(id), UpdateExpression: 'SET #field = :done', ConditionExpression: 'attribute_exists(id)',
      ExpressionAttributeNames: { '#field': field }, ExpressionAttributeValues: { ':done': { BOOL: true } },
    })),
    setLocation: (id, value, order) => updateField(id, 'location', value, 'locationUpdate', order),
    setStatus: (id, value, order, history) => conditional(new UpdateItemCommand({
      ...key(id), UpdateExpression: 'SET #state = :value, statusUpdate = :order, #history = list_append(if_not_exists(#history, :empty), :event)',
      ConditionExpression: 'attribute_exists(id) AND #state <> :value AND (attribute_not_exists(statusUpdate) OR statusUpdate < :order)',
      ExpressionAttributeNames: { '#state': 'status', '#history': 'history' },
      ExpressionAttributeValues: { ':value': { S: value }, ':order': { N: order }, ':empty': { L: [] }, ':event': { L: [{ S: history }] } },
    })),
    markStatusNotified: (id, order) => conditional(new UpdateItemCommand({
      ...key(id), UpdateExpression: 'SET statusNotified = :order', ConditionExpression: 'statusUpdate = :order',
      ExpressionAttributeValues: { ':order': { N: order } },
    })),
    savePhoto: (Key, Body) => s3.send(new PutObjectCommand({ Bucket: BUCKET, Key, Body, ContentType: 'image/jpeg' })),
    async loadPhoto(Key) {
      try {
        const result = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key }));
        return await result.Body.transformToByteArray();
      } catch (error) {
        if (error.name === 'NoSuchKey') return null;
        throw error;
      }
    },
    async labels(Name) {
      const result = await rekognition.send(new DetectLabelsCommand({
        Image: { S3Object: { Bucket: BUCKET, Name } }, MaxLabels: 20, MinConfidence: 75,
      }));
      return (result.Labels || []).map(label => label.Name);
    },
    async speech(Text) {
      const result = await polly.send(new SynthesizeSpeechCommand({ Text, OutputFormat: 'mp3', VoiceId: 'Joanna', Engine: 'standard' }));
      return await result.AudioStream.transformToByteArray();
    },
  };
}

let workerHandler;
exports.worker = update => {
  workerHandler ??= createWorker({ aws: awsServices(), telegram, maintenanceChat: process.env.MAINTENANCE_CHAT });
  return workerHandler(update);
};
exports.createWorker = createWorker;
exports.classify = classify;
