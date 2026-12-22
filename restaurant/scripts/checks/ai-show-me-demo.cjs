#!/usr/bin/env node
'use strict';

/**
 * Scripted check of "Show me" against the demo server (sample cafe, no real data, no internet).
 *
 * It signs in as the manager, files a pending price proposal for one product through the same
 * route the assistant's proposals use, presses "Show me" on the card, and proves:
 *   - the price is NOT saved while the pointer moves, nor while Confirm / Cancel is waiting;
 *   - Confirm saves the price (through the normal apply route), the list shows it, and the
 *     notice says what was saved; "Stopped" is never shown unless a person stopped or cancelled;
 *   - a touch stops the show and changes nothing;
 *   - a price more than three times the old one carries the amber "Big change" line.
 * Afterwards the price is put back with the assistant's own undo. Then, as the owner, each other
 * screen the pointer knows (item name, item active, category name, receipt footer, charge name
 * and charge value) is shown once and cancelled.
 *
 * Start the demo first (after `npm run build` and `npm run build:frontend`):
 *   PORT=3151 KDS_PORT=3152 SERVER_APP_PORT=3153 node scripts/docs/demo-server.cjs
 * Run:
 *   NODE_PATH=$(npm root -g) node scripts/checks/ai-show-me-demo.cjs
 * Options (environment): BASE (default http://127.0.0.1:3151), SHOTS (folder for pictures),
 * SIZE (default 1366x768), CHROME (default /usr/bin/google-chrome).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://127.0.0.1:3151';
const SHOTS = process.env.SHOTS || '';
const [WIDTH, HEIGHT] = (process.env.SIZE || '1366x768').split('x').map(Number);
const TAG = `${WIDTH}x${HEIGHT}`;
const NEW_PRICE = 12.99;
// TARGETS=only skips the price run; TARGETS=skip runs the price run alone.
const TARGETS = process.env.TARGETS || 'all';

async function main() {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'manager@blueharbor.local', password: 'DemoPassword123!' }),
  }).then((res) => res.json());
  const token = login.access_token;
  assert.ok(token, 'manager signs in to the demo');
  const api = async (method, url, body) => {
    const res = await fetch(`${BASE}/api${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    assert.ok(res.ok, `${method} ${url} -> ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
    return data;
  };
  const products = (await api('GET', '/products')).products;
  const product = products.find((item) => !item.variants || item.variants.length === 0);
  assert.ok(product, 'the demo has a product with one price');
  const oldPrice = Number(product.price);
  const BIG = NEW_PRICE > oldPrice * 3 || NEW_PRICE < oldPrice / 3;
  const savedPrice = async () =>
    Number((await api('GET', '/products')).products.find((item) => item.id === product.id).price);
  // Leftovers of an earlier run would hide the card under test.
  for (const stale of (await api('GET', '/ai/proposals')).proposals) {
    await api('POST', `/ai/proposals/${stale.id}/discard`);
  }
  const fileProposal = async () =>
    (
      await api('POST', '/ai/proposals', {
        changes: [
          {
            tool: 'catalog.product.price',
            entityType: 'product',
            entityId: product.id,
            field: 'price',
            before: oldPrice,
            after: NEW_PRICE,
            expectedUpdatedAt: product.updated_at ?? null,
          },
        ],
      })
    ).proposalId;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  });
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const stoppedNotices = () => page.getByText(/^Stopped\. Nothing was changed/).count();
  const shot = async (name) => {
    if (!SHOTS) return;
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});
    await page.screenshot({ path: path.join(SHOTS, `${name}-${TAG}.png`) });
    console.log('picture', `${name}-${TAG}.png`);
  };
  const signIn = async (email) => {
    await context.clearCookies();
    await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.evaluate(() => window.localStorage.clear());
    await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(2500);
    const passwordTab = page
      .getByRole('tab', { name: /Password/i })
      .or(page.getByRole('button', { name: /^Password$/i }))
      .first();
    if (await passwordTab.count()) await passwordTab.click().catch(() => {});
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill('DemoPassword123!');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(5000);
  };
  const openAssistant = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('flo:open-ai-assistant')));
    await page.getByTestId('ai-proposal-card').first().waitFor({ timeout: 15000 });
  };

  /** One pass per other screen the pointer knows: shown as the owner, then cancelled. */
  async function otherTargets() {
    const ownerLogin = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@blueharbor.local', password: 'DemoPassword123!' }),
    }).then((res) => res.json());
    const owner = async (method, url, body) => {
      const res = await fetch(`${BASE}/api${url}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerLogin.access_token}`,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      assert.ok(res.ok, `${method} ${url} -> ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
      return data;
    };
    const category = (await owner('GET', '/categories')).categories.find((item) => !item.parent_id);
    const chargesBefore = (await owner('GET', '/settings/charges')).charges;
    const charge = {
      id: 'show-me-service',
      name: 'Service charge',
      type: 'percentage',
      value: 10,
      calculation_basis: 'net',
      order_types: ['dine_in'],
      is_optional: false,
      is_default_active: true,
      is_active: true,
    };
    await owner('PUT', '/settings/charges', { charges: [...chargesBefore, charge] });
    const snapshot = JSON.stringify({
      product: (await owner('GET', '/products')).products.find((item) => item.id === product.id),
      category: (await owner('GET', '/categories')).categories.find(
        (item) => item.id === category.id,
      ),
      charges: (await owner('GET', '/settings/charges')).charges,
    });
    const edit = (tool, entityType, entityId, field, before, after) => ({
      tool,
      entityType,
      entityId,
      field,
      before,
      after,
      expectedUpdatedAt: null,
    });
    const cases = [
      [
        'product-name',
        edit(
          'catalog.product.update',
          'product',
          product.id,
          'name',
          product.name,
          `${product.name} Deluxe`,
        ),
        /Deluxe/,
        /\/products/,
      ],
      [
        'product-active',
        edit('catalog.product.update', 'product', product.id, 'is_available', 1, 0),
        /Inactive/,
        /\/products/,
      ],
      [
        'category-name',
        edit(
          'catalog.category.update',
          'category',
          category.id,
          'name',
          category.name,
          `${category.name} Bar`,
        ),
        /Bar/,
        /tab=categories/,
      ],
      [
        'receipt-footer',
        edit(
          'settings.text.propose',
          'setting',
          'receipt_footer',
          'receipt_footer',
          null,
          'Thank you. See you again soon.',
        ),
        /See you again soon/,
        /tab=receipts-printers/,
      ],
      [
        'charge-name',
        edit('setup.propose', 'charge', charge.id, 'name', charge.name, 'Table service'),
        /Table service/,
        /tab=pos/,
      ],
      [
        'charge-value',
        edit('setup.propose', 'charge', charge.id, 'value', 10, 12),
        /12/,
        /tab=pos/,
      ],
    ];
    try {
      await signIn('owner@blueharbor.local');
      for (const [name, change, expectValue, expectUrl] of cases) {
        for (const stale of (await owner('GET', '/ai/proposals')).proposals) {
          await owner('POST', `/ai/proposals/${stale.id}/discard`);
        }
        const listed = (await owner('GET', '/ai/proposals')).proposals;
        assert.equal(listed.length, 0);
        // The server fills in the current value and time stamp the way a tool does.
        const current = await owner('POST', '/ai/proposals', { changes: [change] }).catch(
          (error) => {
            throw new Error(`${name}: ${error.message}`);
          },
        );
        assert.ok(current.proposalId, `${name}: proposal filed`);
        await page.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2500);
        await openAssistant();
        const title = (await page.getByTestId('ai-proposal-title').first().innerText()).trim();
        assert.ok(
          title && !/unknown/i.test(title),
          `${name}: the card has a proper title (${title})`,
        );
        await page.getByTestId('ai-proposal-show').first().click();
        await page.getByTestId('ai-show-dock').waitFor({ timeout: 20000 });
        await page.waitForTimeout(400);
        assert.match(page.url(), expectUrl, `${name}: the right screen`);
        assert.match(
          await page.getByTestId('ai-show-value').innerText(),
          expectValue,
          `${name}: the new value is on the field`,
        );
        assert.equal(await stoppedNotices(), 0, `${name}: no stray notice`);
        assert.equal(
          await page.getByTestId('ai-show-big-change').count(),
          0,
          `${name}: no price warning`,
        );
        for (const id of ['ai-show-dock', 'ai-show-value', 'ai-show-confirm', 'ai-show-cancel']) {
          const box = await page.getByTestId(id).boundingBox();
          assert.ok(
            box &&
              box.x >= 0 &&
              box.y >= 0 &&
              box.x + box.width <= WIDTH &&
              box.y + box.height <= HEIGHT,
            `${name}: ${id} is inside the screen (${JSON.stringify(box)})`,
          );
        }
        await shot(`target-${name}`);
        await page.getByTestId('ai-show-cancel').click();
        await page.getByTestId('ai-show').waitFor({ state: 'detached', timeout: 5000 });
      }
      assert.equal(
        JSON.stringify({
          product: (await owner('GET', '/products')).products.find(
            (item) => item.id === product.id,
          ),
          category: (await owner('GET', '/categories')).categories.find(
            (item) => item.id === category.id,
          ),
          charges: (await owner('GET', '/settings/charges')).charges,
        }),
        snapshot,
        'showing and cancelling changed nothing',
      );
    } finally {
      for (const stale of (await owner('GET', '/ai/proposals')).proposals) {
        await owner('POST', `/ai/proposals/${stale.id}/discard`);
      }
      await owner('PUT', '/settings/charges', { charges: chargesBefore });
    }
  }
  try {
    if (TARGETS !== 'only') {
      await fileProposal();
      assert.equal(await savedPrice(), oldPrice, 'a pending proposal saves nothing');
      // Sign in on the screen, the way a manager does.
      await signIn('manager@blueharbor.local');
      await page.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2500);

      await openAssistant();
      const showButton = page.getByTestId('ai-proposal-show').first();
      await showButton.waitFor({ timeout: 5000 });
      assert.equal(
        (await page.getByTestId('ai-proposal-title').first().innerText()).trim(),
        'Price change',
        'the card has a proper title',
      );
      assert.equal(
        await page.getByTestId('ai-big-change').count(),
        BIG ? 1 : 0,
        'the card warns only about a big change',
      );
      await shot('1-card-with-show-me');

      // 2. The full walkthrough, watched from start to Confirm.
      const started = Date.now();
      await showButton.click();
      await page.getByTestId('ai-show-banner').waitFor({ timeout: 5000 });
      assert.equal(
        await page.getByTestId('ai-proposal-card').first().isVisible(),
        false,
        'the assistant steps aside',
      );
      await shot('2-start-banner-and-pointer');
      await page.waitForFunction(
        () => document.querySelector('[data-testid="ai-show"]')?.dataset.phase === 'typing',
        null,
        { timeout: 15000 },
      );
      assert.equal(await savedPrice(), oldPrice, 'not saved while the value is being typed');
      await page.getByTestId('ai-show-dock').waitFor({ timeout: 10000 });
      const tookMs = Date.now() - started;
      await page.waitForTimeout(400);
      await shot('3-pointer-on-field-new-value-confirm');
      assert.equal(await stoppedNotices(), 0, 'no "Stopped" notice while Confirm is waiting');
      assert.equal(
        await page.getByTestId('ai-show-big-change').count(),
        BIG ? 1 : 0,
        'the Big change line shows only for a big change',
      );
      const typed = (await page.getByTestId('ai-show-value').innerText()).trim();
      assert.match(typed, /12[.,]99/, `the new price is on the field (${typed})`);
      assert.match(await page.getByTestId('ai-show-new').innerText(), /12[.,]99/);
      assert.equal(await savedPrice(), oldPrice, 'NOT saved while Confirm / Cancel is waiting');
      assert.ok(tookMs < 9000, `the walkthrough is quick (${tookMs} ms including the page change)`);

      // Everything stays on screen at this size, and the buttons are big enough to touch.
      for (const id of [
        'ai-show-banner',
        'ai-show-dock',
        'ai-show-value',
        'ai-show-confirm',
        'ai-show-cancel',
        'ai-show-stop',
      ]) {
        const box = await page.getByTestId(id).boundingBox();
        assert.ok(box, `${id} is shown`);
        assert.ok(
          box.x >= 0 && box.y >= 0 && box.x + box.width <= WIDTH && box.y + box.height <= HEIGHT,
          `${id} is inside the ${TAG} screen (${JSON.stringify(box)})`,
        );
        if (/confirm|cancel|stop/.test(id))
          assert.ok(box.height >= 48, `${id} is at least 48px tall`);
      }
      const row = page.locator(`[data-ai-row="${product.id}"]`);
      assert.match(
        await row.locator('[data-ai-field="price"]').innerText(),
        new RegExp(oldPrice.toFixed(2).replace('.', '[.,]')),
        'the page itself still shows the old price',
      );

      // 3. Confirm saves it, through the normal apply route.
      const applyCall = page.waitForResponse((res) =>
        /\/api\/ai\/proposals\/[^/]+\/apply$/.test(res.url()),
      );
      await page.getByTestId('ai-show-confirm').click();
      assert.equal(
        (await applyCall).status(),
        200,
        'Confirm uses the existing proposal apply route',
      );
      await page.getByTestId('ai-show').waitFor({ state: 'detached', timeout: 10000 });
      assert.equal(await savedPrice(), NEW_PRICE, 'saved after Confirm');
      await page.waitForFunction(
        (id) =>
          /12[.,]99/.test(
            document.querySelector(`[data-ai-row="${id}"] [data-ai-field="price"]`)?.textContent ??
              '',
          ),
        product.id,
        { timeout: 10000 },
      );
      await page.getByTestId('ai-batch-undo-card').first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      const savedNotice = page.getByText(/Price saved: .*12[.,]99/);
      await savedNotice.first().waitFor({ timeout: 5000 });
      assert.match(
        await savedNotice.first().innerText(),
        new RegExp(product.name),
        'the notice names the item',
      );
      assert.equal(await stoppedNotices(), 0, 'no "Stopped" notice after Confirm');
      assert.equal(
        await page.getByText('Settings saved').count(),
        0,
        'not the general "Settings saved"',
      );
      await shot('4-saved-with-undo');

      // 4. Undo from the assistant puts the old price back.
      await page.getByTestId('ai-batch-undo-card').first().getByRole('button').click();
      await page.waitForTimeout(1500);
      assert.equal(await savedPrice(), oldPrice, 'undo restores the old price');

      // 5. Cancel at the end leaves everything as it was, and the card stays.
      await fileProposal();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2500);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openAssistant();
      await page.getByTestId('ai-proposal-show').first().click();
      await page.getByTestId('ai-show-dock').waitFor({ timeout: 15000 });
      assert.equal(
        await page.getByTestId('ai-show').getAttribute('data-phase'),
        'ready',
        'reduced motion jumps straight to the highlighted field',
      );
      await shot('5-reduced-motion-jump');
      await page.getByTestId('ai-show-cancel').click();
      await page.getByTestId('ai-show').waitFor({ state: 'detached', timeout: 5000 });
      assert.equal(await savedPrice(), oldPrice, 'Cancel saves nothing');
      await page.getByTestId('ai-proposal-card').first().waitFor({ timeout: 5000 });
      assert.equal(await stoppedNotices(), 1, 'Cancel says it stopped and nothing changed');
      await page.emulateMedia({ reducedMotion: 'no-preference' });

      // 6. A touch while the pointer is moving stops it at once, and nothing changes.
      await page.getByTestId('ai-proposal-show').first().click();
      await page.getByTestId('ai-show-banner').waitFor({ timeout: 5000 });
      await page
        .getByText(/^Stopped\. Nothing was changed/)
        .first()
        .waitFor({ state: 'detached', timeout: 2500 })
        .catch(() => {});
      assert.equal(await stoppedNotices(), 0, 'a new show takes the old notice away');
      await page.waitForFunction(
        () =>
          ['toItem', 'toField', 'typing'].includes(
            document.querySelector('[data-testid="ai-show"]')?.dataset.phase,
          ),
        null,
        { timeout: 15000 },
      );
      await page.mouse.click(Math.round(WIDTH / 2), Math.round(HEIGHT / 2));
      await page.getByTestId('ai-show').waitFor({ state: 'detached', timeout: 5000 });
      assert.equal(await savedPrice(), oldPrice, 'a touch stops the show and saves nothing');
      assert.equal(await stoppedNotices(), 1, 'and says so');
      await page.getByTestId('ai-proposal-card').first().waitFor({ timeout: 5000 });
      await page.waitForTimeout(6000);
      assert.equal(await stoppedNotices(), 0, 'the notice goes away by itself');
    }
    if (TARGETS !== 'skip') await otherTargets();
    assert.deepEqual(errors, [], 'no errors on the page');
  } finally {
    for (const stale of (await api('GET', '/ai/proposals')).proposals) {
      await api('POST', `/ai/proposals/${stale.id}/discard`);
    }
    await browser.close();
  }
  assert.equal(await savedPrice(), oldPrice, 'the demo is left as it was found');
  console.log(`ai-show-me demo check passed at ${TAG}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
