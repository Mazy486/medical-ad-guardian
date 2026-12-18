import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');

// 28 primary portal routes documented in Chapter 6.4 of the Capstone Report
export const PRIMARY_ROUTES = [
  // Auth & onboarding (3)
  '/login',
  '/register',
  '/role-request',
  // Citizen portal (5)
  '/citizen/pre-check',
  '/citizen/facilities',
  '/citizen/violating-facilities',
  '/citizen/report',
  '/citizen/legal-documents',
  // Admin portal (4)
  '/admin/dashboard',
  '/admin/system-administration/users',
  '/admin/system-administration/roles',
  '/admin/system-administration/role-requests',
  // Specialist portal (5)
  '/specialist/dashboard',
  '/specialist/crawler-config',
  '/specialist/extract-results',
  '/specialist/violations',
  '/specialist/statistics',
  // Manager portal (4)
  '/manager/dashboard',
  '/manager/handling',
  '/manager/conflicts',
  '/manager/statistics',
  // Cyber Security portal (3)
  '/cyber-security/dashboard',
  '/cyber-security/cases',
  '/cyber-security/suspects',
  // Facility portal (4)
  '/facility',
  '/facility/violations',
  '/facility/feedbacks',
  '/facility/pre-check',
];

async function isReachable(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/login`, { redirect: 'manual' });
    return res.status >= 200 && res.status < 500;
  } catch {
    return false;
  }
}

async function waitForServer(baseUrl, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isReachable(baseUrl)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function run() {
  const explicitUrl = process.env.FRONTEND_URL;
  let baseUrl = explicitUrl || 'http://127.0.0.1:3000';
  let serverProc = null;

  try {
    if (!explicitUrl && !(await isReachable(baseUrl))) {
      const port = process.env.SMOKE_PORT || '3099';
      baseUrl = `http://127.0.0.1:${port}`;
      const nextBin = path.join(frontendDir, 'node_modules', 'next', 'dist', 'bin', 'next');
      console.log(`Starting Next.js production server on ${baseUrl} ...`);
      serverProc = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', port], {
        cwd: frontendDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      serverProc.stderr.on('data', (d) => {
        const msg = d.toString().trim();
        if (msg) console.error(`[next start] ${msg}`);
      });
      const ready = await waitForServer(baseUrl, 25000);
      if (!ready) {
        throw new Error(`Next.js server did not become ready on ${baseUrl}. Run "npm run build" first.`);
      }
    }

    console.log(`Running ${PRIMARY_ROUTES.length}-route SSR smoke check against ${baseUrl}\n`);
    const latencies = [];
    let passed = 0;
    let failed = 0;

    for (const route of PRIMARY_ROUTES) {
      const t0 = performance.now();
      let status = 0;
      let errMsg = '';
      try {
        const res = await fetch(`${baseUrl}${route}`, { redirect: 'manual' });
        status = res.status;
        await res.arrayBuffer();
      } catch (err) {
        errMsg = err?.message || String(err);
      }
      const ms = performance.now() - t0;
      latencies.push(ms);
      if (status === 200) {
        passed++;
        console.log(`  PASS  ${status}  ${ms.toFixed(1).padStart(6)} ms  ${route}`);
      } else {
        failed++;
        console.error(`  FAIL  ${status}  ${ms.toFixed(1).padStart(6)} ms  ${route}${errMsg ? ` (${errMsg})` : ''}`);
      }
    }

    const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const max = Math.max(...latencies);
    console.log('\n============================================================');
    console.log(
      `FRONTEND ROUTE SMOKE RESULT: ${passed}/${PRIMARY_ROUTES.length} HTTP 200 OK ` +
        `(${failed} failed, avg=${avg.toFixed(1)}ms, max=${max.toFixed(1)}ms)`,
    );
    console.log('============================================================');

    if (failed > 0) process.exitCode = 1;
  } finally {
    if (serverProc) {
      serverProc.kill('SIGTERM');
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
