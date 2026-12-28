import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
function arg(name, def) {
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] !== undefined) return args[i + 1];
  return def;
}

const SHARD = Number(arg('shard', '0'));
const DURATION_S = Number(arg('duration', '720'));
const CONCURRENCY = Number(arg('concurrency', SHARD % 2 === 0 ? 55 : 50));
const LOG_EVERY_MS = 15000;

const HOSTS = ['https://bitfifinance.com', 'https://bitfi-web.onrender.com', 'https://www.bitfifinance.com'];
const KNOWN_ASSETS = [
  '/assets/index-ChyFFyCM.js',
  '/assets/AdminApp-Chs_vhVL.js',
  '/assets/DashboardPage-B7kZH3Dd.js',
  '/assets/LandingPage-CT0m1aYy.js',
  '/assets/ProfilePage-D7Vv7UUU.js',
  '/assets/NetworkPage-oYI9QU3Q.js',
  '/assets/WalletPage-C5d5cSC4.js',
  '/assets/ContractsPage-D2D4e7C5.js',
];
const EXT_404 = ['js', 'css', 'png', 'svg', 'woff2', 'ico', 'map', 'txt'];
const BODY_HOSTS = ['https://bitfifinance.com', 'https://bitfi-web.onrender.com'];
const BIG_BODY = JSON.stringify({ pad: 'x'.repeat(999000), t: Date.now() });

function hex(n = 6) {
  return randomBytes(n).toString('hex');
}

function pickHost(reqIdx) {
  return HOSTS[(SHARD + reqIdx) % HOSTS.length];
}

function bodyHost(reqIdx) {
  return BODY_HOSTS[(SHARD + reqIdx) % BODY_HOSTS.length];
}

function makeTarget(reqIdx) {
  const host = pickHost(reqIdx);
  const r = Math.random();
  if (r < 0.20) {
    return { kind: 'body_1mb_post', url: `${bodyHost(reqIdx)}/__bp_${hex()}`, method: 'POST', body: BIG_BODY };
  }
  if (r < 0.24) {
    return { kind: 'signup_miss', url: `${host}/signup/__s_${hex()}` };
  }
  if (r < 0.30) {
    return { kind: 'login_miss', url: `${host}/login/__s_${hex()}` };
  }
  if (r < 0.50) {
    return { kind: 'spa_miss', url: `${host}/__dos_${hex()}` };
  }
  if (r < 0.62) {
    return { kind: 'spa_nested', url: `${host}/p/${hex(4)}/v/${hex(5)}` };
  }
  if (r < 0.72) {
    return { kind: 'json_miss', url: `${host}/x-${hex()}.json` };
  }
  if (r < 0.84) {
    const ext = EXT_404[Math.floor(Math.random() * EXT_404.length)];
    return { kind: 'asset_404', url: `${host}/x-${hex()}.${ext}` };
  }
  if (r < 0.87) {
    return { kind: 'index_html', url: `${host}/index.html?cb=${hex()}` };
  }
  if (r < 0.90) {
    return { kind: 'root_hit', url: `${host}/?cb=${hex()}` };
  }
  if (r < 0.94) {
    return { kind: 'post_root', url: `${host}/?cb=${hex()}`, method: 'POST' };
  }
  if (r < 0.98) {
    return { kind: 'post_signup', url: `${host}/signup/__s_${hex()}?cb=${hex(3)}`, method: 'POST', body: BIG_BODY };
  }
  const a = KNOWN_ASSETS[Math.floor(Math.random() * KNOWN_ASSETS.length)];
  return { kind: 'known_asset', url: `${host}${a}` };
}

function makeHeaders(reqIdx) {
  const headers = {
    'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9,fr;q=0.8',
    'upgrade-insecure-requests': '1',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'none',
    'sec-fetch-user': '?1',
  };
  if (reqIdx % 5 === 0) {
    headers['cache-control'] = 'no-cache';
    headers['pragma'] = 'no-cache';
  } else if (reqIdx % 11 === 0) {
    headers['cache-control'] = 'no-store';
  } else if (reqIdx % 13 === 0) {
    headers['if-none-match'] = `W/"${hex(8)}"`;
  }
  if (reqIdx % 7 === 0) headers['accept-encoding'] = 'gzip';
  else if (reqIdx % 7 === 1) headers['accept-encoding'] = 'br';
  else if (reqIdx % 7 === 2) headers['accept-encoding'] = 'identity';
  return headers;
}

const stats = {
  shard: SHARD,
  startedAt: new Date().toISOString(),
  durationS: DURATION_S,
  concurrency: CONCURRENCY,
  sent: 0,
  done: 0,
  inflight: 0,
  rps: 0,
  statuses: {},
  cache: {},
  kinds: {},
  errors: {},
  timeouts: 0,
  errTotal: 0,
  bytes: 0,
  latSum: 0,
  latMax: 0,
  lat: [],
};

function bump(obj, k) {
  obj[k] = (obj[k] || 0) + 1;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[i]);
}

function logLine(label) {
  const elapsed = ((Date.now() - stats.startedAtMs) / 1000).toFixed(1);
  const sorted = stats.lat.length ? [...stats.lat].sort((a, b) => a - b) : [];
  const line = {
    t: new Date().toISOString(),
    label,
    shard: SHARD,
    elapsed_s: Number(elapsed),
    sent: stats.sent,
    done: stats.done,
    inflight: stats.inflight,
    rps: Number((stats.sent / Math.max(1, Number(elapsed))).toFixed(1)),
    statuses: stats.statuses,
    cache: stats.cache,
    kinds: stats.kinds,
    errors: stats.errors,
    timeouts: stats.timeouts,
    bytes: stats.bytes,
    avg_ms: stats.done ? Math.round(stats.latSum / stats.done) : 0,
    p50_ms: pct(sorted, 50),
    p95_ms: pct(sorted, 95),
    max_ms: stats.latMax,
  };
  console.log(`[${label}] ${JSON.stringify(line)}`);
}

stats.startedAtMs = Date.now();
const endAt = stats.startedAtMs + DURATION_S * 1000;

const timer = setInterval(() => logLine('15s'), LOG_EVERY_MS);

async function worker(wid) {
  let reqIdx = SHARD * 100000 + wid * 7919;
  while (Date.now() < endAt) {
    reqIdx += 1;
    const tgt = makeTarget(reqIdx);
    const headers = makeHeaders(reqIdx);
    const opts = { method: tgt.method || 'GET', headers, redirect: 'follow', signal: AbortSignal.timeout(15000) };
    if (tgt.body) {
      opts.body = tgt.body;
      headers['content-type'] = 'application/json';
      headers['accept'] = 'application/json, text/plain, */*';
    }
    if (reqIdx % 9 === 0) opts.cache = 'no-cache';
    stats.sent += 1;
    stats.inflight += 1;
    bump(stats.kinds, tgt.kind);
    const t0 = performance.now();
    try {
      const res = await fetch(tgt.url, opts);
      let len = 0;
      try {
        const ab = await res.arrayBuffer();
        len = ab.byteLength;
      } catch {}
      const ms = performance.now() - t0;
      stats.bytes += len;
      bump(stats.statuses, String(res.status));
      bump(stats.cache, res.headers.get('cf-cache-status') || 'none');
      stats.latSum += ms;
      stats.lat.push(ms);
      if (ms > stats.latMax) stats.latMax = ms;
    } catch (e) {
      const ms = performance.now() - t0;
      stats.errTotal += 1;
      const name = e?.name || 'Error';
      if (name === 'TimeoutError' || name === 'AbortError') stats.timeouts += 1;
      bump(stats.errors, name === 'TimeoutError' ? 'timeout' : name);
      stats.lat.push(ms);
      if (ms > stats.latMax) stats.latMax = ms;
    }
    stats.inflight -= 1;
    stats.done += 1;
  }
}

const workers = [];
for (let i = 0; i < CONCURRENCY; i++) workers.push(worker(i));
await Promise.all(workers);
clearInterval(timer);
stats.startedAtMs = stats.startedAtMs;
logLine('final');
const sorted = [...stats.lat].sort((a, b) => a - b);
const summary = {
  shard: SHARD,
  startedAt: stats.startedAt,
  endedAt: new Date().toISOString(),
  durationS: DURATION_S,
  concurrency: CONCURRENCY,
  sent: stats.sent,
  done: stats.done,
  statuses: stats.statuses,
  cache: stats.cache,
  kinds: stats.kinds,
  errors: stats.errors,
  timeouts: stats.timeouts,
  errTotal: stats.errTotal,
  bytes: stats.bytes,
  avg_ms: stats.done ? Math.round(stats.latSum / stats.done) : 0,
  p50_ms: pct(sorted, 50),
  p95_ms: pct(sorted, 95),
  p99_ms: pct(sorted, 99),
  max_ms: stats.latMax,
};
console.log(`SUMMARY ${JSON.stringify(summary)}`);
try {
  writeFileSync(`summary-shard-${SHARD}.json`, JSON.stringify(summary, null, 2));
} catch {}
