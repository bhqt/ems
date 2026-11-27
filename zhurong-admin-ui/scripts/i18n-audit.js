/* Audit i18n key usage across the app against all 4 language packs. */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const LANGS = ['zh-CN', 'en', 'id', 'ru']

function loadLang(code) {
  const file = path.join(SRC, 'i18n', 'lang', `${code}.js`)
  let src = fs.readFileSync(file, 'utf8')
  src = src.replace(/export\s+default\s*/, 'module.exports = ')
  const sandbox = { module: { exports: {} } }
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', src)(sandbox.module, sandbox.module.exports, require)
  return sandbox.module.exports
}

function loadElementLang(code) {
  try {
    const p = path.join(ROOT, 'node_modules', 'element-ui', 'lib', 'locale', 'lang', `${code}.js`)
    if (!fs.existsSync(p)) return {}
    let src = fs.readFileSync(p, 'utf8')
    src = src.replace(/export\s+default\s*/, 'module.exports = ')
    const sandbox = { module: { exports: {} } }
    // eslint-disable-next-line no-new-func
    new Function('module', 'exports', 'require', src)(sandbox.module, sandbox.module.exports, require)
    return sandbox.module.exports
  } catch (e) {
    return {}
  }
}

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out)
    else out[key] = v
  }
  return out
}

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (/\.(vue|js)$/.test(e.name)) acc.push(p)
  }
  return acc
}

// ---- collect key usages from source ----
// Match only real i18n calls: `$t('x')`, `i18n.t('x')`, `this.$t('x')`.
// The negative lookbehind stops `commit('X')` / `component('X')` / `nextTick('X')`
// from being misread as `t('X')`.
const RE = /(?:\$t|i18n\.t|(?<![A-Za-z0-9_$.])t)\(\s*(['"])((?:[^'"\\]|\\.)*?)\1/g
const usage = new Map() // key -> Set(files)
for (const file of walk(SRC)) {
  if (file.includes(path.join('i18n', 'lang'))) continue
  const text = fs.readFileSync(file, 'utf8')
  let m
  RE.lastIndex = 0
  while ((m = RE.exec(text))) {
    const key = m[2]
    if (!key || key.includes('${') || key.includes('+')) continue
    if (!/^[A-Za-z_][\w]*(\.[\w]+)*$/.test(key)) continue
    if (!usage.has(key)) usage.set(key, new Set())
    usage.get(key).add(path.relative(ROOT, file).replace(/\\/g, '/'))
  }
}

// ---- build flattened message maps (mirrors src/i18n/index.js merge order) ----
const maps = {}
for (const code of LANGS) {
  const app = loadLang(code)
  const el = loadElementLang(code)
  const merged = { ...el, ...app }
  // applyModuleKeyAliases from src/i18n/index.js
  for (const [orphan, parent] of Object.entries({ occupancyOrder: 'chargingModule', orderDetail: 'chargingModule' })) {
    if (merged[orphan] && !merged[parent]) merged[parent] = { [orphan]: merged[orphan] }
    else if (merged[orphan] && merged[parent] && !merged[parent][orphan]) {
      merged[parent] = { [orphan]: merged[orphan], ...merged[parent] }
    }
  }
  maps[code] = flatten(merged)
}

// ---- report ----
const allKeys = [...usage.keys()].sort()
const problems = []
for (const key of allKeys) {
  const missing = LANGS.filter(l => !(key in maps[l]))
  const nonString = LANGS.filter(l => key in maps[l] && typeof maps[l][key] !== 'string')
  const empty = LANGS.filter(l => key in maps[l] && maps[l][key] === '')
  if (missing.length || nonString.length) {
    problems.push({ key, missing, nonString, empty, files: [...usage.get(key)] })
  }
}

console.log(`scanned keys: ${allKeys.length}`)
console.log(`problem keys: ${problems.length}\n`)
for (const p of problems) {
  const bits = []
  if (p.missing.length) bits.push(`MISSING in [${p.missing.join(', ')}]`)
  if (p.nonString.length) bits.push(`NON-STRING in [${p.nonString.join(', ')}]`)
  console.log(`${p.key}\n    ${bits.join(' | ')}\n    used: ${p.files.slice(0, 3).join(', ')}${p.files.length > 3 ? ` (+${p.files.length - 3} more)` : ''}`)
}

console.log('\n=== per-locale missing counts ===')
for (const l of LANGS) {
  const n = problems.filter(p => p.missing.includes(l)).length
  console.log(`${l}: ${n}`)
}
