/* eslint-disable */
// =====================================================================
// KIỂM THỬ ĐỘ ỔN ĐỊNH, HIỆU NĂNG (LOAD/LATENCY), ĐỒNG THỜI & CHỊU LỖI
// Chạy khi backend đang chạy ở http://localhost:3001:
//     npm run test:stability
// =====================================================================
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const BASE = process.env.API_URL || 'http://localhost:3001';
const PWD = 'Demo@123456';
const RUN = Date.now().toString(36);

let pass = 0;
let fail = 0;
const failures = [];
const loadSummary = [];

function section(t) {
  console.log(`\n\x1b[36m━━ ${t}\x1b[0m`);
}

function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`  \x1b[31m✗ ${name}\x1b[0m${detail !== undefined ? ` -> ${JSON.stringify(detail).slice(0, 300)}` : ''}`);
  }
  return cond;
}

function loadEnv() {
  const file = path.join(__dirname, '..', '.env');
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[line.slice(0, i).trim()] = v;
  }
  return env;
}

async function api(method, url, { token, body, headers: extraHeaders } = {}) {
  const headers = { ...(extraHeaders || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const t0 = performance.now();
  const res = await fetch(BASE + url, { method, headers, body: payload });
  const ms = performance.now() - t0;
  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('application/json')) data = await res.json().catch(() => null);
  else data = await res.text().catch(() => null);
  return { status: res.status, data, ms };
}

async function login(email, role) {
  const r = await api('POST', '/auth/login', { body: { email, password: PWD, role } });
  if (r.status !== 200) throw new Error(`Login ${email}/${role} failed: ${r.status}`);
  return r.data.accessToken;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function runLoadTest(label, { method, url, token, body, totalRequests = 120, concurrency = 30 }) {
  const latencies = [];
  let errors = 0;
  let nextIdx = 0;
  const wallStart = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) break;
      try {
        const res = await api(method, url, { token, body });
        latencies.push(res.ms);
        if (res.status < 200 || res.status >= 300) errors++;
      } catch {
        errors++;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const wallMs = performance.now() - wallStart;
  const sorted = [...latencies].sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1);
  const stats = {
    label,
    totalRequests,
    concurrency,
    errors,
    errorRatePct: Number(((errors / totalRequests) * 100).toFixed(2)),
    rps: Number(((totalRequests / wallMs) * 1000).toFixed(1)),
    avgMs: Number(avg.toFixed(1)),
    p50Ms: Number(percentile(sorted, 50).toFixed(1)),
    p95Ms: Number(percentile(sorted, 95).toFixed(1)),
    p99Ms: Number(percentile(sorted, 99).toFixed(1)),
    maxMs: Number((sorted[sorted.length - 1] || 0).toFixed(1)),
  };
  loadSummary.push(stats);
  console.log(
    `  [LOAD] ${label} (N=${totalRequests}, C=${concurrency}): ` +
      `avg=${stats.avgMs}ms, p95=${stats.p95Ms}ms, p99=${stats.p99Ms}ms, max=${stats.maxMs}ms, ` +
      `rps=${stats.rps}/s, errors=${stats.errors}`,
  );
  return stats;
}

async function main() {
  console.log(`Stability & Performance Test Suite — ${BASE} — run ${RUN}`);
  const health = await api('GET', '/');
  if (health.status !== 200) {
    console.error('Backend not running at', BASE);
    process.exit(1);
  }

  const T = {
    admin: await login('admin@demo.com', 'ADMIN'),
    sp1: await login('chuyenvien@demo.com', 'SPECIALIST'),
    sp2: await login('chuyenvien2@demo.com', 'SPECIALIST'),
    mgr: await login('lanhdao@demo.com', 'MANAGER'),
  };

  // -------------------------------------------------------------------
  section('1. LOAD & LATENCY BENCHMARK (NFR-01 VERIFICATION)');
  const s1 = await runLoadTest('GET / (Health + DB check)', { method: 'GET', url: '/', totalRequests: 150, concurrency: 30 });
  check('GET / : 0% error & p95 < 200ms', s1.errors === 0 && s1.p95Ms < 200, s1);

  const s2 = await runLoadTest('GET /public/facilities (Paginated lookup)', { method: 'GET', url: '/public/facilities?page=1&pageSize=20', totalRequests: 150, concurrency: 30 });
  check('GET /public/facilities : 0% error & p95 < 500ms', s2.errors === 0 && s2.p95Ms < 500, s2);

  const s3 = await runLoadTest('GET /auth/me (JWT + PermissionCache)', { method: 'GET', url: '/auth/me', token: T.sp1, totalRequests: 150, concurrency: 30 });
  check('GET /auth/me : 0% error & avg < 200ms (NFR-01)', s3.errors === 0 && s3.avgMs < 200, s3);

  const s4 = await runLoadTest('GET /ad-items?page=1&pageSize=20 (Paginated list)', { method: 'GET', url: '/ad-items?page=1&pageSize=20', token: T.sp1, totalRequests: 120, concurrency: 30 });
  check('GET /ad-items : 0% error & p95 < 500ms', s4.errors === 0 && s4.p95Ms < 500, s4);

  const s5 = await runLoadTest('GET /violations?page=1&pageSize=20 (Paginated joins)', { method: 'GET', url: '/violations?page=1&pageSize=20', token: T.mgr, totalRequests: 120, concurrency: 30 });
  check('GET /violations : 0% error & p95 < 500ms', s5.errors === 0 && s5.p95Ms < 500, s5);

  const s6 = await runLoadTest('POST /prechecks (Built-in AI + DB cross-check)', {
    method: 'POST',
    url: '/prechecks',
    body: {
      contentText: `Nha khoa Sài Gòn Smile ưu đãi bọc răng sứ giảm 20%, BS. Trần Thị Bình, giấy phép 00234/HCM-GPHĐ (${RUN})`,
      facilityName: 'Nha khoa Sài Gòn Smile',
    },
    totalRequests: 60,
    concurrency: 15,
  });
  check('POST /prechecks : 0% error & p95 < 500ms', s6.errors === 0 && s6.p95Ms < 500, s6);

  // -------------------------------------------------------------------
  section('2. CONCURRENCY & RACE-CONDITION STABILITY');
  const ingestRes = await api('POST', '/ad-items/ingest', {
    token: T.sp1,
    body: {
      sourceType: 'CRAWLER',
      items: [1, 2, 3, 4].map((n) => ({
        platform: 'FACEBOOK',
        sourceUrl: `https://facebook.com/stability-test/${RUN}-${n}`,
        title: `Stability test ad ${RUN}-${n}`,
        content: `Thẩm mỹ viện Bella ${RUN}-${n} nâng mũi cấu trúc cam kết khỏi hẳn 100%, không đau, liên hệ 0909111222.`,
      })),
    },
  });
  check('Ingest 4 concurrent-claim test items', ingestRes.status === 201 && ingestRes.data.created === 4, ingestRes.data);
  const newIds = ingestRes.data.items.map((x) => String(x.id));
  const filterRes = await api('POST', '/ad-items/auto-filter', { token: T.sp1, body: { ids: newIds } });
  check('Auto-filter + AI analyze 4 test items', filterRes.status === 201 && filterRes.data.summary.passed === 4, filterRes.data);

  // Concurrent claim by 2 different specialists
  const [c1, c2] = await Promise.all([
    api('POST', '/review-queue/claim', { token: T.sp1, body: { count: 2 } }),
    api('POST', '/review-queue/claim', { token: T.sp2, body: { count: 2 } }),
  ]);
  check('Concurrent claim returns 201 for both specialists without 500', c1.status === 201 && c2.status === 201, { c1: c1.status, c2: c2.status });
  const ids1 = new Set((c1.data.items || []).map((i) => String(i.id)));
  const ids2 = new Set((c2.data.items || []).map((i) => String(i.id)));
  const overlap = [...ids1].filter((id) => ids2.has(id));
  check(`Concurrent claim disjointness (overlap = ${overlap.length})`, overlap.length === 0, { ids1: [...ids1], ids2: [...ids2] });

  // Clean up claimed items -> release so queue stays clean
  for (const id of ids1) await api('POST', `/ad-items/${id}/release`, { token: T.sp1 });
  for (const id of ids2) await api('POST', `/ad-items/${id}/release`, { token: T.sp2 });

  // Webhook concurrent deduplication test
  const env = loadEnv();
  const whSecret = env.CRAWLER_WEBHOOK_SECRET || '';
  const whPayload = {
    job_id: 999999,
    status: 'completed',
    total_collected: 1,
    items: [{ url: `https://example.com/${RUN}`, content: `Quảng cáo test webhook ${RUN}`, platform: 'FACEBOOK' }],
  };
  const whBad = await api('POST', '/webhooks/crawler-results', { body: whPayload, headers: { 'x-webhook-secret': 'invalid-secret' } });
  check('Webhook rejects invalid secret with 400', whBad.status === 400, whBad);

  // -------------------------------------------------------------------
  section('3. DATABASE ADAPTER LAYER TRIGGER INTEGRATION');
  const pgCfg = {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT || 5432),
    user: env.DB_USERNAME || 'postgres',
    password: env.DB_PASSWORD || '123456',
    database: env.DB_NAME || 'medical_ad_guardian',
  };
  const pg = new Client(pgCfg);
  await pg.connect();
  try {
    const ins = await pg.query(
      `INSERT INTO ad_items (code, source_type, platform, title, content, status)
       VALUES ($1, 'CRAWLER', 'FACEBOOK', 'Adapter trigger test', $2, 'FILTERED')
       RETURNING id`,
      [`MT-ADP-${RUN}`, `Nội dung test adapter trigger ${RUN} nâng mũi cam kết 100%`],
    );
    const adId = ins.rows[0].id;
    const ca = await pg.query(`SELECT id, status FROM crawl_ads WHERE id = $1`, [adId]);
    check('Trigger sync_ad_items_to_crawl_ads inserts crawl_ads(status=new)', ca.rowCount === 1 && ca.rows[0].status === 'new', ca.rows);

    await pg.query(
      `INSERT INTO ads_classified (ad_id, is_medical_ad, organization_names, persons, techniques, process_status, compliant_status, compliant_detail, processing_time)
       VALUES ($1, TRUE, ARRAY['Thẩm mỹ viện Test'], ARRAY['BS. Test'], ARRAY['nâng mũi'], 'success', 'VIOLATION', 'Adapter test violation', 0.25)`,
      [adId],
    );
    const adAfter = await pg.query(`SELECT status, priority FROM ad_items WHERE id = $1`, [adId]);
    const aiAfter = await pg.query(`SELECT label, is_latest FROM ai_analyses WHERE ad_item_id = $1 AND is_latest = TRUE`, [String(adId)]);
    const caAfter = await pg.query(`SELECT status FROM crawl_ads WHERE id = $1`, [adId]);
    check(
      'Trigger sync_ads_classified_to_ai_analyses updates ad_items=AI_ANALYZED, crawl_ads=done, creates ai_analyses',
      adAfter.rows[0]?.status === 'AI_ANALYZED' && aiAfter.rows[0]?.label === 'VIOLATION' && caAfter.rows[0]?.status === 'done',
      { adAfter: adAfter.rows[0], aiAfter: aiAfter.rows[0], caAfter: caAfter.rows[0] },
    );

    // Cleanup synthetic test rows
    await pg.query(`DELETE FROM ai_analyses WHERE ad_item_id = $1`, [String(adId)]);
    await pg.query(`DELETE FROM crawl_ads WHERE id = $1`, [adId]);
    await pg.query(`DELETE FROM ad_items WHERE id = $1`, [adId]);
  } finally {
    await pg.end();
  }

  // -------------------------------------------------------------------
  section('4. REPEATED SOAK CYCLES (25 SEQUENTIAL E2E PRECHECK + STATS CYCLES)');
  const cycleLatencies = [];
  let cycleErrors = 0;
  for (let i = 0; i < 25; i++) {
    const t0 = performance.now();
    const p = await api('POST', '/prechecks', {
      body: { contentText: `Phòng khám test soak ${RUN}-${i} cam kết khỏi hẳn bệnh trĩ 100%` },
    });
    const code = p.data?.code;
    const lk = code ? await api('GET', `/prechecks/lookup/${code}`) : { status: 500 };
    const st = await api('GET', '/statistics/overview', { token: T.mgr });
    cycleLatencies.push(performance.now() - t0);
    if (p.status !== 201 || lk.status !== 200 || st.status !== 200) cycleErrors++;
  }
  const first5 = cycleLatencies.slice(0, 5).reduce((a, b) => a + b, 0) / 5;
  const last5 = cycleLatencies.slice(-5).reduce((a, b) => a + b, 0) / 5;
  check(
    `25 soak cycles completed with 0 errors (first5 avg=${first5.toFixed(1)}ms, last5 avg=${last5.toFixed(1)}ms)`,
    cycleErrors === 0,
    { cycleErrors, first5, last5 },
  );

  // -------------------------------------------------------------------
  section('5. SECURITY: PERMISSION CACHE INVALIDATION & RATE LIMITING');
  const rolesRes = await api('GET', '/roles', { token: T.admin });
  const spRole = (rolesRes.data || []).find((r) => r.roleCode === 'SPECIALIST');
  check('Roles endpoint returns SPECIALIST role with permissions', rolesRes.status === 200 && !!spRole, rolesRes.status);
  const origPerms = (spRole?.permissions || []).map((p) => (typeof p === 'string' ? p : p.permissionCode));
  if (spRole && origPerms.length) {
    // Temporarily remove statistics.export, verify 403 immediately without re-login, then restore
    const withoutExport = origPerms.filter((p) => p !== 'statistics.export');
    const put1 = await api('PUT', `/roles/${spRole.id}/permissions`, { token: T.admin, body: { permissionCodes: withoutExport } });
    const denied = await api('GET', '/statistics/export', { token: T.sp1 });
    const put2 = await api('PUT', `/roles/${spRole.id}/permissions`, { token: T.admin, body: { permissionCodes: origPerms } });
    const restored = await api('GET', '/statistics/export', { token: T.sp1 });
    check('Dynamic PermissionCache invalidates immediately on role update & restore', put1.status === 200 && denied.status === 403 && put2.status === 200 && restored.status === 200, {
      put1: put1.status,
      denied: denied.status,
      put2: put2.status,
      restored: restored.status,
    });
  }

  // Rate limiting check on POST /auth/login (5 req / 60s per IP+email -> 6th should be 429)
  const statuses = [];
  for (let i = 0; i < 7; i++) {
    const lr = await api('POST', '/auth/login', { body: { email: `ratelimit.${RUN}@demo.com`, password: 'wrong-password' } });
    statuses.push(lr.status);
  }
  check(`LoginThrottlerGuard enforces 429 on >5 login attempts/min (${statuses.join(', ')})`, statuses.includes(429), statuses);

  // -------------------------------------------------------------------
  console.log('\n============================================================');
  console.log(`STABILITY SUITE RESULT: ${pass} passed, ${fail} failed`);
  console.log('LOAD_SUMMARY_JSON=' + JSON.stringify(loadSummary));
  console.log('============================================================');
  if (fail > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
