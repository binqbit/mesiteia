import { Kafka, logLevel, Partitioners } from 'kafkajs'
import { mode, openDatabase, validate } from '../../libs/database/store'
import { Queue, loop } from '../../libs/jobs/queue'
const topic = 'mesiteia.work.v1'
async function main() {
  const db = await openDatabase(),
    m = mode()
  await validate(db, m)
  const queue = new Queue(db, m)
  const brokers = process.env.KAFKA_BROKERS?.split(',')
  if (!brokers?.length) throw Error('KAFKA_BROKERS required')
  const kafka = new Kafka({
    brokers,
    clientId: 'mesiteia',
    logLevel: logLevel.ERROR,
  })
  const admin = kafka.admin()
  await admin.connect()
  await admin.createTopics({
    topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
    waitForLeaders: true,
  })
  await admin.disconnect()
  const producer = kafka.producer({
    allowAutoTopicCreation: false,
    idempotent: true,
    maxInFlightRequests: 1,
    createPartitioner: Partitioners.DefaultPartitioner,
  })
  const consumer = kafka.consumer({
    groupId: 'mesiteia-standups-v1',
    allowAutoTopicCreation: false,
  })
  let ready = false
  consumer.on(consumer.events.GROUP_JOIN, () => {
    ready = true
  })
  consumer.on(consumer.events.CRASH, ({ payload }) => {
    ready = false
    if (!payload.restart) process.exit(1)
  })
  await producer.connect()
  await consumer.connect()
  await consumer.subscribe({ topic, fromBeginning: true })
  await consumer.run({
    eachMessage: async ({ message }) => {
      const id = message.value?.toString()
      if (id && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id))
        await queue.consume(id, Date.now())
    },
  })
  const stop = loop(
    queue,
    async (id) => {
      await producer.send({
        topic,
        acks: -1,
        messages: [{ key: id, value: id }],
      })
    },
    () => ready,
  )
  const shutdown = async () => {
    await stop()
    await consumer.disconnect()
    await producer.disconnect()
    await db.close()
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}
main().catch(() => {
  console.error(
    'Could not start worker. Check migrations and broker configuration.',
  )
  process.exit(1)
})
