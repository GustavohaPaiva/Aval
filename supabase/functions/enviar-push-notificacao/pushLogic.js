const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const PEDIDO_TYPES = new Set([
  'order_approval_request',
  'order_approved',
  'order_rejected',
  'pedido_fields_updated',
])

const BACKOFF_MINUTES = [1, 5, 15, 60, 180]
const STALE_PROCESSING_MS = 10 * 60 * 1000

export function exchangeRatePushAllowed({ type, role }) {
  if (type !== 'exchange_rate_changed') return true
  return role === 'gestor'
}

export function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value)
}

function stripControls(value) {
  let out = ''
  for (const char of value) {
    const code = char.charCodeAt(0)
    out += (code <= 31 || code === 127) ? ' ' : char
  }
  return out
}

function hasControlChar(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 31 || code === 127) return true
  }
  return false
}

function clip(value, max) {
  if (typeof value !== 'string') return ''
  const cleaned = stripControls(value).trim()
  if (cleaned.length <= max) return cleaned
  return `${cleaned.slice(0, Math.max(0, max - 1))}…`
}

/**
 * Aceita só caminho do próprio app. Bloqueia URL absoluta, protocol-relative e escapes.
 */
export function safeNotificationPath(input) {
  if (typeof input !== 'string') return '/notificacoes'
  const trimmed = input.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/notificacoes'
  if (trimmed.includes('\\') || trimmed.includes('://')) return '/notificacoes'
  if (hasControlChar(trimmed)) return '/notificacoes'

  let url
  try {
    url = new URL(trimmed, 'https://aval.local')
  } catch {
    return '/notificacoes'
  }
  if (url.origin !== 'https://aval.local') return '/notificacoes'
  if (url.username || url.password) return '/notificacoes'
  return `${url.pathname}${url.search}${url.hash}`
}

/** Resolve o caminho seguro dentro do escopo do service worker (respeita o base path). */
export function urlWithinAppScope(path, scope) {
  const safe = safeNotificationPath(path)
  let base
  try {
    base = new URL(scope)
  } catch {
    return safe
  }
  const resolved = new URL(safe.replace(/^\//, ''), base)
  if (resolved.origin !== base.origin) return base.href
  if (!resolved.pathname.startsWith(base.pathname)) return base.href
  return resolved.href
}

/**
 * Mesmo destino da tela interna (NotificacoesPage.handleOpen).
 * Sem simulação, o push abre a lista de notificações.
 */
export function notificationTargetPath({ type, simulationId, role }) {
  if (simulationId == null || String(simulationId).trim() === '') {
    return '/notificacoes'
  }
  const id = encodeURIComponent(String(simulationId))
  const isGestor = role === 'gestor'
  if (
    type === 'order_approved'
    || type === 'pedido_fields_updated'
    || type === 'pagamento_vencimento'
  ) {
    return `/pedido/${id}`
  }
  if (type === 'simulation_gestor_updated') {
    return `/simulador?simulationId=${id}`
  }
  if (PEDIDO_TYPES.has(type) && isGestor) return `/pedido/${id}`
  if (type === 'order_conversion_request') {
    return `/simulador?simulationId=${id}`
  }
  if (type === 'order_rejected') return '/pedidos'
  return `/simulador?simulationId=${id}`
}

const DEFAULT_APP_ORIGIN = 'https://aval-fertilizantes.online'

function displayFields({ title, body, notificationId, url }) {
  return {
    title: clip(title, 120) || 'Aval',
    body: clip(body, 240),
    notificationId: isUuid(notificationId) ? notificationId : null,
    url: safeNotificationPath(url),
  }
}

export function httpsOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

/** URL absoluta no mesmo site. O push declarativo do iOS exige isso em `navigate`. */
export function absoluteAppUrl(path, appOrigin) {
  const origin = httpsOrigin(appOrigin)
  if (!origin) return null
  const resolved = new URL(safeNotificationPath(path), `${origin}/`)
  if (resolved.origin !== origin) return null
  return resolved.href
}

function pathFromNavigate(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:') return null
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return null
  }
}

/** Número do ícone. 0 limpa a bolinha. Acima de 99 fica 99. */
export function appBadgeCount(value) {
  const count = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(count)) return null
  const whole = Math.trunc(count)
  if (whole < 0) return null
  if (whole > 99) return 99
  return whole
}

/**
 * Formato declarativo (web_push 8030): o iOS/iPadOS mostra o aviso mesmo se o
 * service worker não acordar. Os campos no topo mantêm o service worker antigo.
 * `app_badge` é a bolinha do ícone no iPhone e no Mac.
 */
export function buildPushPayload({ title, body, notificationId, url, appOrigin, badge }) {
  const display = displayFields({ title, body, notificationId, url })
  const origin = httpsOrigin(appOrigin) || DEFAULT_APP_ORIGIN
  const notification = {
    title: display.title,
    lang: 'pt-BR',
    dir: 'ltr',
    body: display.body,
    navigate: absoluteAppUrl(display.url, origin),
    data: {
      url: display.url,
      notificationId: display.notificationId,
    },
  }
  const badgeCount = appBadgeCount(badge)
  if (badgeCount != null) notification.app_badge = badgeCount
  if (display.notificationId) notification.tag = `aval-${display.notificationId}`
  return {
    web_push: 8030,
    notification,
    ...display,
  }
}

export function pushDisplayFromPayload(raw) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const note = data.web_push === 8030 && data.notification && typeof data.notification === 'object'
    ? data.notification
    : null
  const nested = note?.data && typeof note.data === 'object' ? note.data : {}
  const fields = displayFields({
    title: note?.title ?? data.title,
    body: note?.body ?? data.body,
    notificationId: nested.notificationId ?? data.notificationId,
    url: nested.url ?? data.url ?? pathFromNavigate(note?.navigate),
  })
  const badge = appBadgeCount(note?.app_badge ?? data.app_badge)
  if (badge == null) return fields
  return { ...fields, badge }
}

export function canClaimDelivery(row, nowMs) {
  if (!row || !Number.isFinite(row.attempts) || row.attempts >= 5) return false
  if (row.status === 'sent' || row.status === 'skipped') return false
  if (row.status === 'pending' || row.status === 'failed') {
    const due = new Date(row.next_attempt_at).getTime()
    return Number.isFinite(due) && due <= nowMs
  }
  if (row.status === 'processing') {
    const started = new Date(row.processing_started_at).getTime()
    if (!Number.isFinite(started)) return true
    return nowMs - started >= STALE_PROCESSING_MS
  }
  return false
}

export function deliveryResultPatch(attempts, outcome, errorCode, nowMs) {
  const now = new Date(nowMs).toISOString()
  if (outcome === 'sent') {
    return {
      status: 'sent',
      sent_at: now,
      last_error: null,
      processing_started_at: null,
    }
  }
  if (outcome === 'skipped') {
    return {
      status: 'skipped',
      last_error: clip(errorCode, 500) || 'skipped',
      processing_started_at: null,
    }
  }
  const minutes = BACKOFF_MINUTES[Math.min(Math.max(attempts, 1), 5) - 1]
  const willRetry = attempts < 5
  return {
    status: 'failed',
    last_error: clip(errorCode, 500) || 'push_failed',
    processing_started_at: null,
    next_attempt_at: willRetry
      ? new Date(nowMs + minutes * 60 * 1000).toISOString()
      : now,
  }
}
