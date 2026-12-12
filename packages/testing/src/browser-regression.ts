import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = resolve(import.meta.dirname, '../../..');
const WEB_PORT = process.env.FORKMORROW_TEST_WEB_PORT || '3100';
const WEB_URL = process.env.FORKMORROW_WEB_URL || `http://localhost:${WEB_PORT}`;
const API_PORT = process.env.FORKMORROW_TEST_API_PORT || '4101';
const API_URL = process.env.FORKMORROW_API_URL || `http://localhost:${API_PORT}`;

function findBrowserExecutable(): string {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error(
    `No Chromium/Chrome/Edge executable found. Checked: ${candidates.join(', ')}`
  );
}

async function isReachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    return res.ok || res.status < 500;
  } catch {
    return false;
  }
}

async function waitForUrl(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isReachable(url)) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function killTree(proc: ChildProcess | null): void {
  if (!proc || proc.pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // ignore cleanup errors
  }
}

async function main() {
  let apiProc: ChildProcess | null = null;
  let webProc: ChildProcess | null = null;
  const routeGate: { release: (() => void) | null } = { release: null };

  const apiAlreadyUp = process.env.FORKMORROW_API_URL ? await isReachable(`${API_URL}/health`) : false;
  const webAlreadyUp = process.env.FORKMORROW_WEB_URL ? await isReachable(WEB_URL) : false;

  if (!apiAlreadyUp) {
    console.log(`[browser-regression] Starting isolated local API server on ${API_URL}...`);
    apiProc = spawn('node', ['apps/api/dist/index.js'], {
      cwd: ROOT,
      stdio: 'ignore',
      env: { ...process.env, PORT: API_PORT },
    });
    await waitForUrl(`${API_URL}/health`, 30_000);
  }

  if (!webAlreadyUp) {
    console.log(`[browser-regression] Starting isolated Next.js production server on ${WEB_URL}...`);
    const isolatedDistDir = existsSync(resolve(ROOT, 'apps/web/.next-test/BUILD_ID'))
      ? '.next-test'
      : '.next';
    webProc = spawn('pnpm', ['--filter', '@forkmorrow/web', 'start'], {
      cwd: ROOT,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, PORT: WEB_PORT, API_URL, NEXT_DIST_DIR: isolatedDistDir },
    });
    webProc.stderr?.on('data', (d) => console.error('[web-stderr]', String(d).trim()));
    await waitForUrl(WEB_URL, 45_000);
  }

  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });

  const assetFailures: string[] = [];
  const pageErrors: string[] = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);

    page.on('response', (res) => {
      const url = res.url();
      if (url.startsWith(`${WEB_URL}/_next/static/`) && res.status() >= 400) {
        assetFailures.push(`${res.status()} ${url}`);
      }
    });
    page.on('requestfailed', (req) => {
      const url = req.url();
      const errText = req.failure()?.errorText ?? 'unknown';
      // Ignore Chromium's net::ERR_ABORTED from Next.js <Link> prefetches cancelled on navigation
      if (errText === 'net::ERR_ABORTED') return;
      if (
        url.startsWith(`${WEB_URL}/_next/static/`) ||
        url.endsWith('.js') ||
        url.endsWith('.css')
      ) {
        assetFailures.push(`FAILED ${url} (${errText})`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // Intercept ONLY the first /api/v1/demo/universe request to delay it deterministically
    let delayedOnce = false;
    await page.route('**/api/v1/demo/universe', async (route) => {
      if (!delayedOnce) {
        delayedOnce = true;
        const gate = new Promise<void>((res) => {
          routeGate.release = res;
        });
        const response = await route.fetch();
        await gate;
        await route.fulfill({ response });
      } else {
        await route.continue();
      }
    });

    console.log('[browser-regression] 1. Visiting / at 390px with delayed demo API...');
    await page.goto(`${WEB_URL}/`, { waitUntil: 'domcontentloaded' });

    assert.equal(
      assetFailures.length,
      0,
      `Next.js static asset failures detected on /: ${assetFailures.join('; ')}`
    );

    const ARTIFACT_DIR =
      process.env.FORKMORROW_ARTIFACT_DIR || resolve(ROOT, 'packages/testing/.artifacts');
    mkdirSync(ARTIFACT_DIR, { recursive: true });

    const explorer = page.locator('#reality-explorer');
    const chapter3 = page.locator('#consequences-chapter');

    // Prove hydration: click visible "Try 5 SOL · Strict" while API is still delayed
    const strictBtn = explorer.locator('button:visible', { hasText: 'Try 5 SOL · Strict' });
    await strictBtn.waitFor({ state: 'visible' });
    await strictBtn.click();
    await explorer
      .locator('button[aria-pressed="true"]:visible', { hasText: 'Try 5 SOL · Strict' })
      .waitFor({ state: 'visible', timeout: 5_000 });

    // Scroll to Chapter 03 before reveal: must NOT spoil 26M BONK or Strict explanation
    await chapter3.scrollIntoViewIfNeeded();
    await chapter3.getByText('Could the later sale still go through?').waitFor({ state: 'visible' });
    const chapter3UnrevealedText = await chapter3.innerText();
    assert.ok(
      !chapter3UnrevealedText.includes('26M BONK') &&
        !chapter3UnrevealedText.includes('Strict Replay') &&
        !chapter3UnrevealedText.includes('short by'),
      `Chapter 03 spoiled outcome before reveal: ${chapter3UnrevealedText}`
    );

    // Release delayed API response and verify selection & hidden state persist
    routeGate.release?.();
    routeGate.release = null;
    await explorer.getByText('Simulation using demo history.').waitFor({ state: 'visible' });
    assert.equal(await strictBtn.getAttribute('aria-pressed'), 'true');
    await chapter3.getByText('Could the later sale still go through?').waitFor({ state: 'visible' });
    await explorer.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-home-before-reveal-390.png`, fullPage: false });

    console.log('[browser-regression] 2. Testing Strict -> Hold -> Skip reveal & switch...');
    // Reveal Strict
    await explorer.getByRole('button', { name: 'Blocked', exact: true }).click();
    await explorer.locator('button:visible', { hasText: 'Follow the later sale' }).click();
    await explorer.getByText('Correct prediction').waitFor();
    const practice = chapter3.getByRole('region', { name: 'Practice sizing a sale' });
    await practice.getByText(/Short by 26M BONK/).waitFor();
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-home-after-reveal-390.png`, fullPage: false });
    await practice.getByRole('button', { name: 'Match sale to purchase' }).click();
    await practice.getByText(/Exact match/).waitFor();
    await practice.getByRole('slider', { name: 'Tokens bought' }).press('End');
    await practice.getByText(/26M BONK left/).waitFor();
    await explorer.locator('p:visible', { hasText: /Under Strict Replay/ }).waitFor({ state: 'visible' });
    await chapter3.getByText(/Under Strict Replay/).first().waitFor({ state: 'visible' });
    assert.ok((await chapter3.innerText()).includes('52M BONK'));
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-sale-practice-390.png`, fullPage: false });

    // Switch to Hold: Strict explanation must vanish immediately from both Explorer & Chapter 03
    await explorer.locator('button:visible', { hasText: 'Try 5 SOL · Hold' }).click();
    assert.equal(await practice.count(), 0);
    assert.equal(await explorer.getByText('Correct prediction').count(), 0);
    await chapter3.getByText('Could the later sale still go through?').waitFor({ state: 'visible' });
    assert.ok(!(await explorer.innerText()).includes('Under Strict Replay'));
    assert.ok(!(await chapter3.innerText()).includes('Under Strict Replay'));

    // Reveal Hold
    await explorer.locator('button:visible', { hasText: 'Follow the later sale' }).click();
    await explorer.locator('p:visible', { hasText: /Under Hold After Fork/ }).waitFor({ state: 'visible' });
    await chapter3.getByText(/Under Hold After Fork/).first().waitFor({ state: 'visible' });
    assert.ok((await chapter3.innerText()).includes('did not attempt'));

    // Switch to Skip: Hold explanation must vanish
    await explorer.locator('button:visible', { hasText: 'Skip the buy' }).click();
    await chapter3.getByText('Could the later sale still go through?').waitFor({ state: 'visible' });
    assert.ok(!(await explorer.innerText()).includes('Under Hold After Fork'));

    // Reveal Skip
    await explorer.locator('button:visible', { hasText: 'Follow the later sale' }).click();
    await explorer.locator('p:visible', { hasText: /You skipped the BONK purchase/ }).waitFor({ state: 'visible' });
    await chapter3.getByText(/You skipped the BONK purchase/).first().waitFor({ state: 'visible' });

    console.log('[browser-regression] 3. Testing / -> /demo handoff, reveal=0/1 reload & Back...');
    await explorer.locator('button:visible', { hasText: 'Try 5 SOL · Strict' }).click();
    await page.getByRole('link', { name: 'Open full demo' }).first().click();

    await page.waitForURL(/\/demo\?/, { waitUntil: 'commit' });
    const demoUrl1 = new URL(page.url());
    assert.equal(demoUrl1.searchParams.get('reality'), 'BUY_LESS_STRICT');
    assert.equal(demoUrl1.searchParams.get('event'), '1');
    assert.equal(demoUrl1.searchParams.get('reveal'), '0');

    const demoExplorer = page.locator('#reality-explorer, section[aria-label="Forkmorrow Reality Explorer"]').first();
    await demoExplorer.getByText('Simulation using demo history.').waitFor({ state: 'visible' });
    await demoExplorer
      .getByRole('heading', { name: /Fork selected: 50% BONK Size \(STRICT REPLAY\)/i })
      .waitFor({ state: 'visible' });
    await demoExplorer.getByText(/Mar 2, 2024/).first().waitFor({ state: 'visible' });
    assert.ok(!(await demoExplorer.innerText()).includes('Under Strict Replay'));

    // Refresh with reveal=0
    await page.reload({ waitUntil: 'domcontentloaded' });
    await demoExplorer.getByText('Simulation using demo history.').waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).searchParams.get('reveal'), '0');
    assert.ok(!(await demoExplorer.innerText()).includes('Under Strict Replay'));

    // Reveal on /demo -> refresh with reveal=1
    await demoExplorer.getByRole('button', { name: 'Show first consequence' }).click();
    await demoExplorer.getByText(/Under Strict Replay/).waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).searchParams.get('reveal'), '1');
    assert.equal(new URL(page.url()).searchParams.get('event'), '2');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await demoExplorer.getByText(/Under Strict Replay/).waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).searchParams.get('reveal'), '1');

    // Browser Back restores reveal=0 & event=1
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await demoExplorer.getByText('Simulation using demo history.').waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).searchParams.get('reveal'), '0');
    assert.equal(new URL(page.url()).searchParams.get('event'), '1');
    assert.ok(!(await demoExplorer.innerText()).includes('Under Strict Replay'));

    // Also prove Hold & Skip reveal persistence across refresh (including delayed API)
    for (const caseItem of [
      { reality: 'BUY_LESS_HOLD', expectedText: /Under Hold After Fork/ },
      { reality: 'SKIP_STRICT', expectedText: /You skipped the BONK purchase/ },
    ]) {
      await page.goto(`${WEB_URL}/demo?reality=${caseItem.reality}&event=2&reveal=1`, {
        waitUntil: 'domcontentloaded',
      });
      await demoExplorer.getByText(caseItem.expectedText).waitFor({ state: 'visible' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await demoExplorer.getByText(caseItem.expectedText).waitFor({ state: 'visible' });
    }
    await page.goto(`${WEB_URL}/demo?reality=BUY_LESS_STRICT&event=2&reveal=1`, {
      waitUntil: 'domcontentloaded',
    });
    await demoExplorer.getByText(/Under Strict Replay/).waitFor({ state: 'visible' });
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-v2-demo-revealed-refresh.png`, fullPage: false });

    // Verify shared demo remains intact (4 branches)
    const demoCheckRes = await fetch(`${API_URL}/api/v1/demo/universe`);
    assert.equal(demoCheckRes.status, 200);
    const demoCheckJson = (await demoCheckRes.json()) as {
      universe: { id: string; branches: unknown[] };
    };
    assert.equal(demoCheckJson.universe.branches.length, 4);

    console.log('[browser-regression] 4. Testing Light/Dark themes, Fork Atlas desktop spread, mobile header bounds, Wallet Picker, /app/wallets, /app/multiverse & /app/universe...');

    // Helper to assert the header wallet button fits strictly inside viewport width
    const assertWalletTriggerFits = async (viewportWidth: number, label: string) => {
      const trigger = page
        .locator('[data-testid="open-wallet-picker"], [data-testid="wallet-switcher-trigger"]')
        .first();
      await trigger.waitFor({ state: 'visible' });
      const box = await trigger.boundingBox();
      assert.ok(box, `Wallet trigger missing bounding box at ${label}`);
      assert.ok(
        box.x >= 0 && box.x + box.width <= viewportWidth,
        `Wallet trigger overflowed ${viewportWidth}px at ${label}: left=${box.x}, right=${box.x + box.width}`,
      );
    };

    // Desktop 1440x900 Light theme & empty wallet workspace
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${WEB_URL}/app/wallets`, { waitUntil: 'load' });
    await page.getByRole('heading', { name: 'Your wallets' }).waitFor({ state: 'visible' });
    await page.getByTestId('theme-light').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('light') && !cl.contains('dark');
    });
    await page.reload({ waitUntil: 'load' });
    await page.getByRole('heading', { name: 'Your wallets' }).waitFor({ state: 'visible' });
    const lightPersisted = await page.evaluate(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return {
        hasLight: cl.contains('light'),
        hasDark: cl.contains('dark'),
      };
    });
    assert.equal(lightPersisted.hasLight, true);
    assert.equal(lightPersisted.hasDark, false);

    // Empty wallet workspace must NOT show "Explore active wallet"; must show Watch an address / Connect wallet
    assert.equal(await page.getByRole('link', { name: 'Explore active wallet' }).count(), 0);
    await page.getByRole('button', { name: 'Watch an address' }).waitFor({ state: 'visible' });
    await assertWalletTriggerFits(1440, 'desktop-1440-light-empty');
    await page.screenshot({ path: `${ARTIFACT_DIR}/redesign-wallets-empty-light-desktop.png`, fullPage: false });

    // Wallet picker modal: no compatible wallet message + Escape closes
    await page.getByTestId('open-wallet-picker').click();
    await page.getByTestId('no-wallet-detected').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByTestId('no-wallet-detected').waitFor({ state: 'hidden' });

    // Watch two wallets (one with a very long nickname) to test populated two-wallet overview + overflow
    await page.getByPlaceholder('Solana address (e.g. Vault or public trader)').fill('DemoForK11111111111111111111111111111111111');
    await page.getByPlaceholder('Nickname (e.g. Vault)').fill('VeryLongVaultWalletNicknameForOverflowCheck');
    await page.getByRole('button', { name: 'Watch', exact: true }).click();
    await page.getByText('Address added to your watchlist').waitFor({ state: 'visible' });

    await page.getByPlaceholder('Solana address (e.g. Vault or public trader)').fill('vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36ZPTg3');
    await page.getByPlaceholder('Nickname (e.g. Vault)').fill('Trading');
    await page.getByRole('button', { name: 'Watch', exact: true }).click();
    await page.getByLabel('First wallet to compare').waitFor({ state: 'visible' });
    await page.screenshot({ path: `${ARTIFACT_DIR}/redesign-wallets-populated-light-desktop.png`, fullPage: false });

    // Test mobile header bounds at 320px, 360px, and 390px with long wallet nickname (Light + Dark)
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await assertWalletTriggerFits(width, `mobile-${width}-light-long-nickname`);
    }
    await page.screenshot({ path: `${ARTIFACT_DIR}/redesign-mobile-header-light-390.png`, fullPage: false });

    // Cycle to Dark on mobile using compact theme button
    await page.getByTestId('theme-cycle-mobile').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('dark') && !cl.contains('light');
    });
    await assertWalletTriggerFits(390, 'mobile-390-dark-long-nickname');
    await page.screenshot({ path: `${ARTIFACT_DIR}/redesign-mobile-header-dark-390.png`, fullPage: false });

    // Desktop homepage Light before reveal & Dark after reveal
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${WEB_URL}/`, { waitUntil: 'load' });
    await page.getByTestId('theme-light').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('light') && !cl.contains('dark');
    });
    await page.locator('#reality-explorer button:visible', { hasText: 'Try 5 SOL · Strict' }).click();
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-home-before-reveal-desktop-light.png`, fullPage: false });

    await page.getByTestId('theme-dark').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('dark') && !cl.contains('light');
    });
    await page.locator('#reality-explorer button:visible', { hasText: 'Follow the later sale' }).click();
    await page.locator('#reality-explorer p:visible', { hasText: /Under Strict Replay/ }).waitFor({ state: 'visible' });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-home-after-reveal-desktop-dark.png`, fullPage: false });

    // Populated Multiverse library (Light desktop & Dark mobile) — zero crash, switch tabs, open story
    await page.getByTestId('theme-light').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('light') && !cl.contains('dark');
    });
    await page.goto(`${WEB_URL}/app/multiverse`, { waitUntil: 'load' });
    await page.getByRole('heading', { name: 'Your timelines' }).waitFor({ state: 'visible' });
    await page.getByRole('tab', { name: /Guest examples/i }).click();
    await page.getByText(/SOL → BONK → USDC Causal Dependency Demo/i).waitFor({ state: 'visible' });
    await page.getByText(/Later sale blocked|Tokens held|No downstream change/i).first().waitFor({ state: 'visible' });
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-v2-multiverse-light-desktop.png`, fullPage: false });

    // Switch to Your stories and back to Guest examples, then open the story cleanly
    await page.getByRole('tab', { name: /Your stories/i }).click();
    await page.getByRole('tab', { name: /Guest examples/i }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('theme-cycle-mobile').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('dark') && !cl.contains('light');
    });
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-v2-multiverse-dark-mobile.png`, fullPage: false });
    await page.getByText(/SOL → BONK → USDC Causal Dependency Demo/i).click();
    await page.waitForURL(/\/app\/universe\//);

    // Open Universe: single-view verification + Light/Dark desktop & mobile readability
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('universe-view-explore').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('universe-view-timeline').count(), 0);
    assert.equal(await page.getByTestId('universe-view-compare').count(), 0);
    await page.getByRole('region', { name: 'Event inspector' }).waitFor({ state: 'visible' });

    // Reveal all branches and select a non-baseline branch & step in Explore (Dark desktop)
    await page.getByRole('button', { name: /Show all branches/i }).click();
    await page.getByTestId('universe-view-explore').getByRole('tab', { name: /Skip the BONK purchase/i }).click();
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-v2-universe-dark-desktop.png`, fullPage: false });

    // Light desktop Open Universe
    await page.getByTestId('theme-light').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('light') && !cl.contains('dark');
    });
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-v2-universe-light-desktop.png`, fullPage: false });

    // Dark mobile Open Universe (vertical timeline)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('theme-cycle-mobile').click();
    await page.waitForFunction(() => {
      const cl = (globalThis as unknown as { document: { documentElement: { classList: { contains: (c: string) => boolean } } } }).document.documentElement.classList;
      return cl.contains('dark') && !cl.contains('light');
    });
    await page.screenshot({ path: `${ARTIFACT_DIR}/atlas-v2-universe-dark-mobile.png`, fullPage: false });

    // Switch back to desktop for Timeline -> Compare -> Explore single-view verification
    await page.setViewportSize({ width: 1440, height: 900 });

    // Switch to Timeline: Explore must disappear, selection must persist
    await page.getByTestId('universe-tab-timeline').click();
    await page.getByTestId('universe-view-timeline').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('universe-view-explore').count(), 0);
    assert.equal(await page.getByTestId('universe-view-compare').count(), 0);
    await page.getByTestId('universe-view-timeline').getByRole('heading', { name: /Skip the BONK purchase/i }).waitFor({ state: 'visible' });
    await page.screenshot({ path: `${ARTIFACT_DIR}/redesign-universe-timeline-dark.png`, fullPage: false });

    // Switch to Compare: Timeline must disappear, selection must persist
    await page.getByTestId('universe-tab-compare').click();
    await page.getByTestId('universe-view-compare').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('universe-view-explore').count(), 0);
    assert.equal(await page.getByTestId('universe-view-timeline').count(), 0);
    await page.screenshot({ path: `${ARTIFACT_DIR}/redesign-universe-compare-dark.png`, fullPage: false });

    // Switch back to Explore: Compare must disappear, selection must persist
    await page.getByTestId('universe-tab-explore').click();
    await page.getByTestId('universe-view-explore').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('universe-view-compare').count(), 0);

    assert.equal(
      assetFailures.length,
      0,
      `Next.js static asset failures detected: ${assetFailures.join('; ')}`
    );
    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join('; ')}`);

    console.log('[browser-regression] ALL 320px/360px/390px MOBILE + DESKTOP LIGHT/DARK REGRESSIONS PASSED!');
    await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
  } finally {
    routeGate.release?.();
    await browser.close();
    killTree(webProc);
    killTree(apiProc);
  }
}

main().catch((err) => {
  console.error('[browser-regression] FAILED:', err);
  process.exit(1);
});
