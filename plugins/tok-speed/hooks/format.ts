// Text formatting shared by the log lines and the readout: tokens, times, money, the model and effort tag.

const pad = (n: number) => String(n).padStart(2, '0')

export const stamp = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export const compact = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n)

export const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`

// Dollars as /cost prints them, so the two compare digit for digit: two decimals past half a
// dollar, four up to it.
export const money = (usd: number) => (usd > 0.5 ? usd.toFixed(2) : usd.toFixed(4))

// How long agents ran, cut down to the second: `45s`, `4m12s`, `1h12m`. From an hour on the
// seconds go, so the field stays short on a long session.
export const dur = (ms: number) => {
  const s = Math.floor(Math.max(0, ms) / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m${pad(s % 60)}s`
  return `${Math.floor(s / 3600)}h${pad(Math.floor(s / 60) % 60)}m`
}

// Tokens in use against a window, finer than `compact`: `125.3k`, `500k`, `1M`.
export const tokenCount = (n: number) => {
  // From here on one decimal of a thousand would read `1000k`.
  const [value, unit] = n >= 999_950 ? [n / 1e6, 'M'] : n >= 1e3 ? [n / 1e3, 'k'] : [n, '']
  return `${value.toFixed(1).replace(/\.0$/, '')}${unit}`
}

// How long until a window resets: `46m`, `1h30m`, `5d`. Cut down to the unit shown.
export const countdown = (ms: number) => {
  const m = Math.floor(ms / 60_000)
  if (m < 1) return '<1m'
  if (m < 60) return `${m}m`
  if (m < 24 * 60) return `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}m` : ''}`
  return `${Math.floor(m / (24 * 60))}d`
}

// A version part is one or two digits; a snapshot date has eight.
const VERSION_PART = /^\d{1,2}$/

// Short model name for the readout, family plus dotted version (`opus-5.5`), from any
// provider's id. No family list, so a new family needs no code change.
export const modelTag = (id: string) => {
  const s = id
    .trim()
    .replace(/^.*\//, '') // Bedrock ARN: …/foundation-model/<id>
    .replace(/\[[^\]]*\]$/, '') // context variant: [1m]
    .replace(/@.*$/, '') // Vertex: @20250805
    .replace(/-v\d+(?::\d+)?$/, '') // Bedrock: -v1:0
    .replace(/^(?:[a-z]+\.)*anthropic\./, '') // Bedrock: us. / global. / anthropic.
    .replace(/^claude-/, '')
    .replace(/-(?:\d{8}|latest)$/, '') // snapshot date or -latest
  const parts = s.split('-').filter(Boolean)
  // Legacy ids put the version first (3-5-haiku), current ones after the family (opus-4-1).
  let i = 0
  while (i < parts.length && VERSION_PART.test(parts[i]!)) i++
  const rest = parts.slice(i)
  let j = rest.length
  while (j > 0 && VERSION_PART.test(rest[j - 1]!)) j--
  const family = rest.slice(0, j).join('-')
  const version = [...parts.slice(0, i), ...rest.slice(j)].join('.')
  if (!family) return s
  return version ? `${family}-${version}` : family
}

// A model tag written out as a name: `opus-5.5` is `Opus 5.5`. A tag of another shape stays as it is.
export const modelName = (tag: string) => {
  const m = /^([a-z]+(?:-[a-z]+)*)(?:-(\d+(?:\.\d+)*))?$/.exec(tag)
  if (!m) return tag
  const family = m[1]!.split('-').map(w => w[0]!.toUpperCase() + w.slice(1)).join(' ')
  return m[2] ? `${family} ${m[2]}` : family
}

// A request's effort for the tag: a level as named (`high`), a token budget shortened (`32K`).
export const effortLabel = (effort?: string | number) => (typeof effort === 'number' ? compact(effort) : effort)
