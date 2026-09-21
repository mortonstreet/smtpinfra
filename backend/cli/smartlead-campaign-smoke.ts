import dotenv from 'dotenv'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

/**
 * Prove a campaign can be built in Smartlead programmatically, end to end,
 * against the real API.
 *
 * `test/public-api.test.ts` already proves the orchestration is correct — what
 * it cannot prove is that Smartlead still accepts these payloads, because the
 * fake accepts whatever it is handed. This is the other half: same code path,
 * real remote.
 *
 * It is deliberately safe to run. The campaign it creates is never started, so
 * no mail leaves: it is left in Smartlead as a draft you can inspect, and
 * `--cleanup` stops it afterwards. Leads are addressed to a domain reserved for
 * exactly this by RFC 2606.
 *
 *   pnpm --filter backend cli:smartlead-smoke              # uses the stored key
 *   pnpm --filter backend cli:smartlead-smoke -- --key=sk_… # or an explicit one
 *   pnpm --filter backend cli:smartlead-smoke -- --cleanup
 *
 * Exits non-zero on the first failure, naming the step, so it can gate a deploy.
 */

const isValidUrl = (value: string | undefined) => {
  if (!value?.trim()) return false
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

// Same guard as every other CLI here: config validates REDIS_URL at import time
// and backend/.env's value does not parse, so anything importing config dies
// before main() runs.
if (!isValidUrl(process.env.REDIS_URL)) {
  process.env.REDIS_URL = 'redis://localhost:6380'
}
process.env.SMTPINFRA_CLI = '1'
if (!process.env.DB_CONNECTION_TIMEOUT_MS) {
  process.env.DB_CONNECTION_TIMEOUT_MS = '20000'
}
if (!process.env.DB_PORT) {
  process.env.DB_PORT = '6543'
}

const argOf = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]
const hasFlag = (name: string) => process.argv.includes(`--${name}`)

const step = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
  process.stdout.write(`  ${label} … `)
  try {
    const result = await fn()
    console.log('ok')
    return result
  } catch (error) {
    console.log('FAILED')
    console.error(`    ${error instanceof Error ? error.message : error}`)
    throw error
  }
}

const main = async () => {
  const { createSmartleadClient } = await import(
    '@/integrations/smartlead.integration'
  )

  let apiKey = argOf('key') ?? process.env.SMARTLEAD_API_KEY

  if (!apiKey) {
    const { db } = await import('@/lib/db')
    const row = await db
      .selectFrom('integration')
      .select('apiKey')
      .where('provider', '=', 'smartlead')
      .where('isActive', '=', true)
      .executeTakeFirst()
    apiKey = row?.apiKey ?? undefined
    if (apiKey) console.log('Using the Smartlead key stored in the database.')
  }

  if (!apiKey) {
    console.error(
      'No Smartlead API key. Pass --key=…, set SMARTLEAD_API_KEY, or store one\n' +
        "on the integration row where provider='smartlead'.",
    )
    process.exit(2)
  }

  const smartlead = createSmartleadClient(apiKey)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const name = `smoke-${stamp}`

  console.log(`\nSmartlead campaign smoke test  (campaign "${name}")\n`)

  const verified = await step('verify api key', async () => {
    const result = await smartlead.verifyApiKey()
    if (!result.valid) throw new Error(result.message)
    return result
  })
  void verified

  const accounts = await step('list email accounts', () =>
    smartlead.listAllEmailAccounts(),
  )
  console.log(`    ${accounts.length} email accounts visible`)

  if (!accounts.length) {
    console.error(
      '\nNo email accounts in Smartlead — a campaign cannot be assigned senders.',
    )
    process.exit(1)
  }

  const campaignId = await step('create campaign', () =>
    smartlead.createCampaign({
      name,
      dailySendingLimit: 10,
      timezone: 'America/New_York',
    }),
  )
  console.log(`    campaign id ${campaignId}`)

  await step('save sequences', () =>
    smartlead.saveCampaignSequences(campaignId, [
      {
        subject: 'Smoke test — please ignore',
        email_body: '<p>Automated connectivity check. No action needed.</p>',
      },
      {
        subject: 'Smoke test follow-up — please ignore',
        email_body: '<p>Second step, to prove multi-step sequences save.</p>',
        seq_delay_details: { delay_in_days: 3 },
      },
    ]),
  )

  const sender = accounts[0]
  await step(`assign sender (${sender.from_email})`, () =>
    smartlead.assignEmailAccountsToCampaign(campaignId, [sender.id]),
  )

  await step('add leads', () =>
    // example.com is reserved by RFC 2606 and cannot receive mail.
    smartlead.addLeadsToCampaign(campaignId, [
      { email: 'smoke-1@example.com', first_name: 'Smoke', last_name: 'One' },
      { email: 'smoke-2@example.com', first_name: 'Smoke', last_name: 'Two' },
    ]),
  )

  const stats = await step('read campaign stats', () =>
    smartlead.getCampaignStats(campaignId),
  )
  console.log(`    ${JSON.stringify(stats)}`)

  if (hasFlag('cleanup')) {
    await step('stop campaign', () => smartlead.stopCampaign(campaignId))
  }

  console.log(
    `\nAll steps passed. Campaign ${campaignId} was created and left ` +
      `${hasFlag('cleanup') ? 'stopped' : 'unstarted'} — it has sent nothing.` +
      `\nDelete it in the Smartlead UI when you are done looking at it.\n`,
  )
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(
      `\nSmoke test failed: ${error instanceof Error ? error.message : error}`,
    )
    process.exit(1)
  })
