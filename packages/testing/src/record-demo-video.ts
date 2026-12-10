import { existsSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const BASE_URL = process.env.FORKMORROW_DEMO_URL || 'http://localhost:3000';
const OUTPUT_DIR =
  process.env.FORKMORROW_VIDEO_DIR ||
  'C:\\Users\\Sandesh\\.gemini\\antigravity\\brain\\b4d30a96-d631-4f1d-a268-8d9531c3dfa0';
const FINAL_VIDEO_PATH = resolve(OUTPUT_DIR, 'forkmorrow-demo.webm');

function findBrowserExecutable(): string {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error(`No browser executable found. Checked: ${candidates.join(', ')}`);
}

async function pause(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const res = await fetch(BASE_URL).catch(() => null);
  if (!res || !res.ok) {
    throw new Error(`Local server not reachable at ${BASE_URL}. Ensure pnpm dev is running.`);
  }

  mkdirSync(OUTPUT_DIR, { recursive: true });
  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--disable-gpu', '--no-sandbox'],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: {
      dir: OUTPUT_DIR,
      size: { width: 1280, height: 720 },
    },
  });

  const page = await context.newPage();
  page.setDefaultTimeout(25_000);

  // 1. Homepage Fork Atlas (Light Mode -> Try 5 SOL · Strict -> Reveal -> Dark Mode)
  await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
  await pause(2800);

  const try5Btn = page.getByRole('button', { name: /Try 5 SOL/i }).first();
  if (await try5Btn.isVisible().catch(() => false)) {
    await try5Btn.click();
    await pause(1800);
  }

  const revealBtn = page.getByRole('button', { name: /Follow the later sale/i }).first();
  if (await revealBtn.isVisible().catch(() => false)) {
    await revealBtn.click();
    await pause(2500);
  }

  // Toggle Dark mode
  const darkBtn = page.getByRole('button', { name: 'Dark', exact: true }).first();
  if (await darkBtn.isVisible().catch(() => false)) {
    await darkBtn.click();
    await pause(2000);
  }

  // Scroll to consequences chapter & footer
  await page.evaluate(() => window.scrollTo({ top: 550, behavior: 'smooth' }));
  await pause(2200);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
  await pause(1800);

  // Switch back to Light mode for contrast showcase
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(800);
  const lightBtn = page.getByRole('button', { name: 'Light', exact: true }).first();
  if (await lightBtn.isVisible().catch(() => false)) {
    await lightBtn.click();
    await pause(1200);
  }

  // 2. Wallet Connection Modal & Multi-Wallet Workspace
  const connectBtn = page.getByRole('button', { name: /Connect wallet|Wallet/i }).first();
  if (await connectBtn.isVisible().catch(() => false)) {
    await connectBtn.click();
    await pause(2200);
    const closeDialog = page.getByRole('button', { name: /Close/i }).first();
    if (await closeDialog.isVisible().catch(() => false)) {
      await closeDialog.click();
      await pause(800);
    } else {
      await page.keyboard.press('Escape');
      await pause(800);
    }
  }

  // Visit /app/wallets and watch a public Solana address
  await page.goto(`${BASE_URL}/app/wallets`, { waitUntil: 'domcontentloaded' });
  await pause(2800);

  const watchInput = page.getByPlaceholder(/Solana address|Paste a Solana/i).first();
  if (await watchInput.isVisible().catch(() => false)) {
    await watchInput.fill('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin');
    await pause(900);
    const labelInput = page.getByPlaceholder(/Label|Nickname/i).first();
    if (await labelInput.isVisible().catch(() => false)) {
      await labelInput.fill('Treasury Watch');
      await pause(700);
    }
    const watchSubmit = page.getByRole('button', { name: /Watch/i }).first();
    if (await watchSubmit.isVisible().catch(() => false)) {
      await watchSubmit.click();
      await pause(2200);
    }
  }

  // 3. Multiverse Library
  await page.goto(`${BASE_URL}/app/multiverse`, { waitUntil: 'domcontentloaded' });
  await pause(2800);
  await page.evaluate(() => window.scrollBy({ top: 300, behavior: 'smooth' }));
  await pause(1800);

  // 4. Open Universe: Explore -> Timeline -> Compare
  await page.goto(`${BASE_URL}/app/universe/cmxdp3kf50011ijho2jm80hmo`, {
    waitUntil: 'domcontentloaded',
  });
  await pause(3000);

  const timelineTab = page.getByTestId('universe-tab-timeline');
  if (await timelineTab.isVisible().catch(() => false)) {
    await timelineTab.click();
    await pause(2200);
  }

  const compareTab = page.getByTestId('universe-tab-compare');
  if (await compareTab.isVisible().catch(() => false)) {
    await compareTab.click();
    await pause(2500);
  }

  // 5. Full Interactive Demo + Decision Editor (2 SOL -> 10.4M BONK)
  await page.goto(`${BASE_URL}/demo`, { waitUntil: 'domcontentloaded' });
  await pause(2800);
  const openEditorBtn = page.getByRole('button', { name: /Open full decision editor|Try another amount/i }).first();
  if (await openEditorBtn.isVisible().catch(() => false)) {
    await openEditorBtn.click();
    await pause(1800);
    const amountInput = page.getByLabel(/My amount|Custom amount|Amount/i).first();
    if (await amountInput.isVisible().catch(() => false)) {
      await amountInput.fill('2');
      await pause(2200);
    }
    const closeEditor = page.getByRole('button', { name: /Cancel|Close/i }).first();
    if (await closeEditor.isVisible().catch(() => false)) {
      await closeEditor.click();
      await pause(1000);
    } else {
      await page.keyboard.press('Escape');
    }
  }

  // 6. Blind Replay & System Status
  await page.goto(`${BASE_URL}/app/replay`, { waitUntil: 'domcontentloaded' });
  await pause(2500);

  await page.goto(`${BASE_URL}/status`, { waitUntil: 'domcontentloaded' });
  await pause(2500);

  const video = page.video();
  await context.close();
  await browser.close();

  if (!video) {
    throw new Error('Playwright did not produce a video object.');
  }
  const recordedPath = await video.path();
  copyFileSync(recordedPath, FINAL_VIDEO_PATH);
  const stats = statSync(FINAL_VIDEO_PATH);
  console.log(`Demo video saved to ${FINAL_VIDEO_PATH} (${(stats.size / (1024 * 1024)).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
