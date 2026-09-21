/**
 * Validate a Sentry DSN before handing it to the SDK.
 *
 * `Sentry.init` accepts anything truthy and then posts every event to whatever
 * it parsed out, so a DSN that is present but wrong produces an endless stream
 * of failed requests rather than an error at startup. In this codebase that has
 * happened twice over, in two different ways:
 *
 *   - a DSN with an empty project id (".../ingest.us.sentry.io/" with nothing
 *     after the slash), which parses far enough to build a request URL
 *   - a well-formed DSN whose key and project belong to different projects,
 *     which Sentry rejects with
 *     `403 {"detail":"event submission rejected with_reason: ProjectId"}`
 *
 * The first is structurally detectable and is what this rejects. The second is
 * not — only Sentry knows which key belongs to which project — so the comment
 * exists to say plainly that a clean DSN here is necessary, not sufficient.
 */
export const isUsableSentryDsn = (dsn: string | undefined): boolean => {
  if (!dsn?.trim()) return false

  let parsed: URL
  try {
    parsed = new URL(dsn)
  } catch {
    return false
  }

  // The public key rides in the username position: https://<key>@<host>/<id>
  if (!parsed.username) return false

  // The path is the project id, and an empty one is the failure mode that
  // otherwise reaches Sentry as a request for project "".
  const projectId = parsed.pathname.replace(/^\/+/, '').trim()
  if (!projectId) return false

  return /^\d+$/.test(projectId)
}
