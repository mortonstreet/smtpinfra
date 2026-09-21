/**
 * The mail stack configuration, in one place.
 *
 * There were two builders and they were not the same.
 * `buildMailServerCloudInit` runs on freshly provisioned hosts;
 * `buildExistingServerBootstrapScript` runs over SSH on existing ones. Counted
 * directly in each, the cloud-init path contained **zero** occurrences of
 * `smtp_destination_rate_delay`, `disable_vrfy_command`, `smtpd_helo_required`,
 * OpenDKIM `Canonicalization`, `OversignHeaders` or `flock`, and the SSH path
 * had all six.
 *
 * That divergence is not cosmetic. Every one of the twelve migration targets
 * was built by cloud-init, so every one of them had no outbound pacing and
 * signed DKIM with OpenDKIM's default `relaxed/simple` — whose `simple` body
 * canonicalization breaks on any whitespace change in transit. Resuming the
 * rotation against those hosts ships broken signing to the entire estate.
 *
 * Two builders drifting is not a bug to be fixed once; it is a bug that will
 * recur every time somebody hardens one path. So the configuration lives here,
 * as data, and each builder only decides how to *format* it — cloud-init as
 * YAML `runcmd` entries, SSH as bare shell lines. A directive added here
 * reaches both by construction, and the test suite asserts the two outputs
 * carry an identical directive set.
 */

export interface PostfixDirective {
  key: string
  value: string
  /**
   * Single quotes when the value contains Postfix's own `$variable` syntax.
   *
   * `$myhostname` is resolved by Postfix at runtime, not by the shell. In
   * double quotes bash expands it, finds nothing, and under `set -u` aborts on
   * the spot — after which every line below it silently never ran. That is
   * exactly how hosts bootstrapped over SSH ended up missing their OpenDKIM
   * canonicalization while the step still reported success.
   */
  literal?: boolean
  why?: string
}

/**
 * Directives that depend on the host.
 */
export function hostDirectives(fqdn: string): PostfixDirective[] {
  return [{ key: 'myhostname', value: fqdn }]
}

/** Virtual mailbox delivery — where mail actually lands. */
export const DELIVERY_DIRECTIVES: PostfixDirective[] = [
  {
    key: 'virtual_mailbox_domains',
    value: 'hash:/etc/postfix/virtual/domains',
  },
  { key: 'virtual_mailbox_base', value: '/var/mail/vhosts' },
  { key: 'virtual_mailbox_maps', value: 'hash:/etc/postfix/virtual/mailboxes' },
  { key: 'virtual_uid_maps', value: 'static:5000' },
  { key: 'virtual_gid_maps', value: 'static:5000' },
]

/** SASL against Dovecot, and the DKIM milter. */
export const AUTH_DIRECTIVES: PostfixDirective[] = [
  { key: 'smtpd_sasl_type', value: 'dovecot' },
  { key: 'smtpd_sasl_path', value: 'private/auth' },
  { key: 'smtpd_sasl_auth_enable', value: 'yes' },
  {
    key: 'smtpd_recipient_restrictions',
    value: 'permit_sasl_authenticated,reject_unauth_destination',
  },
  { key: 'milter_default_action', value: 'accept' },
  { key: 'milter_protocol', value: '6' },
  { key: 'smtpd_milters', value: 'inet:127.0.0.1:8891' },
  { key: 'non_smtpd_milters', value: 'inet:127.0.0.1:8891' },
]

/**
 * Outbound pacing.
 *
 * Postfix defaults to 20 parallel connections per destination with no delay
 * between messages. On a cold IP that is a burst pattern receivers read as bot
 * traffic. A non-zero rate delay also pins per-destination concurrency to 1,
 * which is what we want while reputation is being established.
 */
export const PACING_DIRECTIVES: PostfixDirective[] = [
  { key: 'smtp_destination_rate_delay', value: '2s' },
  { key: 'smtp_destination_concurrency_limit', value: '2' },
  { key: 'smtp_destination_recipient_limit', value: '2' },
  { key: 'default_destination_rate_delay', value: '2s' },
  // Give deferred mail time to drain instead of hard-failing during a ramp.
  { key: 'maximal_queue_lifetime', value: '3d' },
  { key: 'bounce_queue_lifetime', value: '1d' },
]

/** Hygiene that receivers score against a sender for getting wrong. */
export const HYGIENE_DIRECTIVES: PostfixDirective[] = [
  {
    key: 'disable_vrfy_command',
    value: 'yes',
    why: 'VRFY lets anyone enumerate valid addresses and is treated as an abuse signal.',
  },
  { key: 'smtpd_helo_required', value: 'yes' },
  {
    key: 'smtpd_banner',
    value: '$myhostname ESMTP',
    literal: true,
    why: 'The default banner advertises "Postfix (Ubuntu)" and the OS build.',
  },
  { key: 'smtp_tls_loglevel', value: '1' },
  { key: 'smtp_tls_note_starttls_offer', value: 'yes' },
  {
    key: 'message_size_limit',
    value: '26214400',
    why: 'Postfix defaults to 10MB, below what Gmail and Microsoft accept; 25MB matches them.',
  },
]

/**
 * Transport security floor.
 *
 * Opportunistic TLS with no floor will happily negotiate SSLv3 or TLS 1.0 with
 * a receiver that offers nothing better, and those are reported as failures by
 * TLS-RPT — which this platform now ingests, so the gap became visible. `may`
 * rather than `encrypt` on the outbound side is deliberate: mandatory TLS to
 * every destination means silently not delivering to the ones that cannot do
 * it, which trades a reputation problem for a delivery problem.
 */
export const TLS_DIRECTIVES: PostfixDirective[] = [
  { key: 'smtpd_tls_security_level', value: 'may' },
  { key: 'smtp_tls_security_level', value: 'may' },
  {
    key: 'smtpd_tls_mandatory_protocols',
    value: '!SSLv2,!SSLv3,!TLSv1,!TLSv1.1',
  },
  {
    key: 'smtp_tls_mandatory_protocols',
    value: '!SSLv2,!SSLv3,!TLSv1,!TLSv1.1',
  },
  { key: 'smtpd_tls_protocols', value: '!SSLv2,!SSLv3,!TLSv1,!TLSv1.1' },
  { key: 'smtp_tls_protocols', value: '!SSLv2,!SSLv3,!TLSv1,!TLSv1.1' },
  { key: 'smtpd_tls_mandatory_ciphers', value: 'high' },
  { key: 'tls_preempt_cipherlist', value: 'no' },
]

export function allDirectives(fqdn: string): PostfixDirective[] {
  return [
    ...hostDirectives(fqdn),
    ...DELIVERY_DIRECTIVES,
    ...AUTH_DIRECTIVES,
    ...PACING_DIRECTIVES,
    ...HYGIENE_DIRECTIVES,
    ...TLS_DIRECTIVES,
  ]
}

/** Render one directive as a `postconf -e` invocation. */
export function postconfCommand(directive: PostfixDirective): string {
  return directive.literal
    ? `postconf -e '${directive.key} = ${directive.value}'`
    : `postconf -e "${directive.key} = ${directive.value}"`
}

export function postfixCommands(fqdn: string): string[] {
  return allDirectives(fqdn).map(postconfCommand)
}

/**
 * The submission service on 587.
 *
 * `postconf -M` is idempotent in the sense that re-running it rewrites the
 * entry rather than appending a second one, which matters because both
 * bootstrap paths may run over the same host.
 */
export const SUBMISSION_COMMANDS: string[] = [
  'postconf -M submission/inet="submission inet n - y - - smtpd"',
  'postconf -P "submission/inet/syslog_name=postfix/submission"',
  'postconf -P "submission/inet/smtpd_tls_security_level=encrypt"',
  'postconf -P "submission/inet/smtpd_sasl_auth_enable=yes"',
  'postconf -P "submission/inet/smtpd_recipient_restrictions=permit_sasl_authenticated,reject"',
]

/**
 * OpenDKIM, written with grep-then-append so a re-run is a no-op.
 *
 * `Canonicalization` is the one that matters most. OpenDKIM's packaged default
 * is `relaxed/simple`, and the `simple` body half invalidates the signature on
 * any whitespace change in transit — which is most real mail paths. Every
 * cloud-init-built host in this estate signed that way.
 */
export const OPENDKIM_COMMANDS: string[] = [
  `grep -q '^Socket' /etc/opendkim.conf && sed -i 's#^Socket.*#Socket inet:8891@localhost#' /etc/opendkim.conf || printf '\\nSocket inet:8891@localhost\\n' >> /etc/opendkim.conf`,
  `grep -q '^KeyTable' /etc/opendkim.conf && sed -i 's#^KeyTable.*#KeyTable refile:/etc/opendkim/key.table#' /etc/opendkim.conf || printf '\\nKeyTable refile:/etc/opendkim/key.table\\n' >> /etc/opendkim.conf`,
  `grep -q '^SigningTable' /etc/opendkim.conf && sed -i 's#^SigningTable.*#SigningTable refile:/etc/opendkim/signing.table#' /etc/opendkim.conf || printf '\\nSigningTable refile:/etc/opendkim/signing.table\\n' >> /etc/opendkim.conf`,
  `grep -q '^ExternalIgnoreList' /etc/opendkim.conf && sed -i 's#^ExternalIgnoreList.*#ExternalIgnoreList refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nExternalIgnoreList refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf`,
  `grep -q '^InternalHosts' /etc/opendkim.conf && sed -i 's#^InternalHosts.*#InternalHosts refile:/etc/opendkim/trusted.hosts#' /etc/opendkim.conf || printf '\\nInternalHosts refile:/etc/opendkim/trusted.hosts\\n' >> /etc/opendkim.conf`,
  `grep -q '^Canonicalization' /etc/opendkim.conf && sed -i 's#^Canonicalization.*#Canonicalization relaxed/relaxed#' /etc/opendkim.conf || printf '\\nCanonicalization relaxed/relaxed\\n' >> /etc/opendkim.conf`,
  `grep -q '^OversignHeaders' /etc/opendkim.conf || printf '\\nOversignHeaders From\\n' >> /etc/opendkim.conf`,
  `grep -q '^SubDomains' /etc/opendkim.conf || printf '\\nSubDomains yes\\n' >> /etc/opendkim.conf`,
]

/**
 * Every directive key the stack is expected to set.
 *
 * Exported so a test can assert both builders emit the same set, and so the
 * configuration scorer can grade a live host against the same list the
 * builders write from. One source of truth, three consumers.
 */
export function expectedDirectiveKeys(): string[] {
  return allDirectives('example.com').map((d) => d.key)
}

// ============================================
// Formatting for each bootstrap path
// ============================================

/**
 * The full mail-stack command list, in the order it must run.
 *
 * OpenDKIM before Postfix so the milter socket exists by the time Postfix is
 * told to talk to it, and submission last because it depends on the main
 * settings it inherits.
 */
export function mailStackCommands(fqdn: string): string[] {
  return [
    ...OPENDKIM_COMMANDS,
    ...postfixCommands(fqdn),
    ...SUBMISSION_COMMANDS,
  ]
}

/**
 * As cloud-init `runcmd` entries.
 *
 * Each command becomes a `  - <cmd>` list item. Emitted from the same array
 * the SSH path uses, so the two cannot drift again — which they did, to the
 * tune of six missing directives across every host in the estate.
 */
export function cloudInitRuncmd(fqdn: string): string {
  return mailStackCommands(fqdn)
    .map((command) => `  - ${command}`)
    .join('\n')
}

/** As bare shell lines for the SSH bootstrap script. */
export function shellScript(fqdn: string): string {
  return mailStackCommands(fqdn).join('\n')
}
