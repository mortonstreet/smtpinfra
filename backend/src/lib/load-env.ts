import fs from 'fs'
import path from 'path'
import dotenv from 'dotenv'

/**
 * Loads environment in two layers so that switching to the local mock never
 * means overwriting real credentials in `.env`.
 *
 *   .env.mock   optional overrides — loaded FIRST, so its keys win
 *   .env        everything else
 *
 * dotenv never overwrites a key that is already set, so "first loaded wins".
 *
 * The direction of this default is deliberate. A stray `.env.mock` silently
 * routes you to the mock, where nothing can be purchased; the failure mode
 * worth engineering against is the opposite one, silently transacting against
 * the live Contabo account, where every instance is prepaid and non-refundable.
 * The provisioning CLI prints whether it hit the live API or the mock, so being
 * on the mock unknowingly is visible rather than silent.
 *
 * Set ENV_FILE to use a different override file, or delete/rename `.env.mock`
 * to run fully against `.env`.
 */
const overrideFile = process.env.ENV_FILE ?? '.env.mock'
const overridePath = path.resolve(process.cwd(), overrideFile)

if (fs.existsSync(overridePath)) {
  dotenv.config({ path: overridePath })
}

dotenv.config()

export const activeEnvOverride = fs.existsSync(overridePath)
  ? overrideFile
  : null
