// Logic tests: run the real userscript on a fake substack.com with a fake API,
// and check exactly who gets blocked or unblocked, and in what order.
// Nothing here touches the real Substack.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'substack-nuke-from-orbit.user.js'), 'utf8');

// The script with its timings shortened so the tests run fast.
function scriptWith({ delay = 0, fetchDelay = 0, backoff = 200 } = {}) {
  let src = SCRIPT;
  for (const [name, value] of [['DELAY_MS', delay], ['FETCH_DELAY_MS', fetchDelay], ['BACKOFF_MS', backoff]]) {
    const re = new RegExp(`const ${name} = \\d+;`);
    if (!re.test(src)) throw new Error(`setting ${name} not found in the script`);
    src = src.replace(re, `const ${name} = ${value};`);
  }
  return src;
}

// ---- the fake world ----------------------------------------------------------
// me = 1, target = 2 (@troll)
// troll's audience: 10, 11 (mutual), 12, 13 (already blocked), 14, plus me and a duplicate
// post 500 / Note 700 likers: 12 (duplicate), 20, 21, 11 (mutual)
// likers' audiences: 20 → 30, 31 · 21 → 32 · 12 → 33
const user = (id) => ({ id, handle: id === 1 ? 'me' : id === 2 ? 'troll' : `u${id}`, name: `User ${id}` });
const lists = (ids) => ({ subscriberLists: [{ groups: [{ users: ids.map(user) }] }] });
const AUDIENCES = {
  1: { subscribers: [11], followers: [] },
  2: { subscribers: [10, 11, 12, 13, 1], followers: [10, 14] },
  20: { subscribers: [30], followers: [31] },
  21: { subscribers: [32], followers: [] },
  12: { subscribers: [33], followers: [] },
};
const LIKERS = [12, 20, 21, 11];

const PAGE = `<!doctype html><html><body>
<button aria-label="Profile actions">…</button>
<button aria-label="More options" id="post">⋯ post</button>
<button aria-label="More options" id="note">⋯ note</button>
<script>
  // Substack's menus belong to React components; the script finds the post through React's fiber tree.
  document.getElementById('post')['__reactFiber$test'] = { memoizedProps: {}, return: { memoizedProps: {},
    return: { memoizedProps: { post: { id: 500, publishedBylines: [{ id: 2, handle: 'troll' }] } } } } };
  document.getElementById('note')['__reactFiber$test'] = { memoizedProps: {},
    return: { memoizedProps: { comment: { id: 700, handle: 'troll' } } } };
  function openMenu() {
    document.querySelector('[role=menu]')?.remove();
    const m = document.createElement('div');
    m.setAttribute('role', 'menu');
    m.innerHTML = '<div>' +
      '<button role="menuitem" class="item"><div><svg></svg></div><div>Copy link</div></button>' +
      '<button role="menuitem" class="item priority_destructive_x1"><div><svg></svg></div><div>Report</div></button></div>';
    document.body.append(m);
  }
  for (const b of document.querySelectorAll('button[aria-label]')) b.addEventListener('click', openMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelector('[role=menu]')?.remove(); });
</script></body></html>`;

async function fakeSubstack(page, opts = {}) {
  const {
    signedIn = true, blocked = [13], name = 'Example Troll',
    rateLimitOnce = [], rateLimitAlways = [], script = scriptWith(),
  } = opts;
  const state = { blockCalls: [], unblockCalls: [], limited: new Set() };
  const json = (route, body, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('https://substack.com/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    let m;
    if (!p.startsWith('/api/')) return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (p === '/api/v1/user/profile/self') return signedIn ? json(route, user(1)) : json(route, {}, 401);
    if ((m = p.match(/^\/api\/v1\/user\/([^/]+)\/public_profile$/))) {
      const h = decodeURIComponent(m[1]);
      if (h === 'troll') return json(route, { ...user(2), name });
      if (h === 'me') return json(route, user(1));
      return json(route, {}, 404);
    }
    if ((m = p.match(/^\/api\/v1\/user\/(\d+)\/subscriber-lists$/))) {
      const id = Number(m[1]);
      if (rateLimitAlways.includes(id)) return json(route, {}, 429);
      if (rateLimitOnce.includes(id) && !state.limited.has(id)) { state.limited.add(id); return json(route, {}, 429); }
      return json(route, lists(AUDIENCES[id]?.[url.searchParams.get('lists')] || []));
    }
    if (p === '/api/v1/post/500/reactors' || p === '/api/v1/comment/700/reactors') return json(route, LIKERS.map(user));
    if (p === '/api/v1/blocks/ids') return json(route, { blocks: blocked, mutes: [], blocked: [] });
    if ((m = p.match(/^\/api\/v1\/blocks\/(\d+)$/))) {
      const id = Number(m[1]);
      if (req.method() === 'POST') {
        expect(req.postDataJSON()).toEqual({ type: 'block', surface: 'profile' });
        state.blockCalls.push(id);
      } else if (req.method() === 'DELETE') {
        expect(url.searchParams.get('surface')).toBe('profile');
        state.unblockCalls.push(id);
      }
      return json(route, {});
    }
    return json(route, { error: `unexpected request ${p}` }, 500);
  });

  await page.goto('https://substack.com/@troll');
  await page.addScriptTag({ content: script });
  return state;
}

const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const menuItem = (page, name) => page.locator('[role=menu] [data-nuke-from-orbit]', { hasText: name });

async function openMenu(page, which) {
  const selector = { profile: 'button[aria-label="Profile actions"]', post: '#post', note: '#note' }[which];
  await page.click(selector);
  await expect(menuItem(page, 'Nuke From Orbit')).toBeVisible();
}

async function pickDegree(page, n) {
  await page.locator(`input[name="nfo-degree"][value="${n}"]`).check();
  await click(page, 'Next');
}

// ---- tests -------------------------------------------------------------------

test('menu items appear on profiles, posts and Notes', async ({ page }) => {
  await fakeSubstack(page);
  for (const which of ['profile', 'post', 'note']) {
    await openMenu(page, which);
    await expect(menuItem(page, 'Undo Nuke')).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('profile nuke: blocks the audience, skips mutuals, me, duplicates and already-blocked, target last', async ({ page }) => {
  const fake = await fakeSubstack(page);
  await openMenu(page, 'profile');
  await menuItem(page, 'Nuke From Orbit').click();
  await expect(page.getByText('Block mutuals too?')).toBeVisible();
  await expect(page.getByText('@u11')).toBeVisible();
  await click(page, 'Nah');
  await expect(page.getByText(/Skipping 1 mutual and 1 already blocked/)).toBeVisible();
  await click(page, 'Nuke it');
  await expect(page.getByText(/^Done\. Blocked 4\. @troll blocked\./)).toBeVisible();
  expect(fake.blockCalls).toEqual([10, 12, 14, 2]);
});

test('No Survivors blocks the mutuals too', async ({ page }) => {
  const fake = await fakeSubstack(page);
  await openMenu(page, 'profile');
  await menuItem(page, 'Nuke From Orbit').click();
  await click(page, 'No Survivors');
  await click(page, 'Nuke it');
  await expect(page.getByText(/^Done\./)).toBeVisible();
  expect(fake.blockCalls).toEqual([10, 12, 14, 11, 2]);
});

test('post nuke defaults to degree 1', async ({ page }) => {
  const fake = await fakeSubstack(page);
  await openMenu(page, 'post');
  await menuItem(page, 'Nuke From Orbit').click();
  await expect(page.locator('input[name="nfo-degree"][value="1"]')).toBeChecked();
  await click(page, 'Next');
  await click(page, 'Nah');
  await click(page, 'Nuke it');
  await expect(page.getByText(/^Done\./)).toBeVisible();
  expect(fake.blockCalls).toEqual([10, 12, 14, 2]);
});

test('degree 2 adds the likers (post and Note)', async ({ page }) => {
  for (const which of ['post', 'note']) {
    const fake = await fakeSubstack(page);
    await openMenu(page, which);
    await menuItem(page, 'Nuke From Orbit').click();
    await pickDegree(page, 2);
    await click(page, 'Nah');
    await expect(page.getByText(/2\s+people who liked the post/)).toBeVisible();
    await click(page, 'Nuke it');
    await expect(page.getByText(/^Done\./)).toBeVisible();
    expect(fake.blockCalls, which).toEqual([10, 12, 14, 20, 21, 2]);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test("degree 3 adds the likers' audiences and waits out rate limits", async ({ page }) => {
  const fake = await fakeSubstack(page, { rateLimitOnce: [21], script: scriptWith({ backoff: 1500 }) });
  await openMenu(page, 'post');
  await menuItem(page, 'Nuke From Orbit').click();
  await pickDegree(page, 3);
  await expect(page.getByText(/Substack is limiting requests/)).toBeVisible();
  await click(page, 'Nah');
  await click(page, 'Nuke it');
  await expect(page.getByText(/^Done\./)).toBeVisible();
  expect(fake.blockCalls).toEqual([10, 12, 14, 20, 21, 33, 30, 31, 32, 2]);
});

test('Stop works during a rate-limit wait', async ({ page }) => {
  const fake = await fakeSubstack(page, { rateLimitAlways: [20], script: scriptWith({ backoff: 60000 }) });
  await openMenu(page, 'post');
  await menuItem(page, 'Nuke From Orbit').click();
  await pickDegree(page, 3);
  await expect(page.getByText(/Substack is limiting requests/)).toBeVisible();
  await click(page, 'Stop');
  await expect(page.getByText(/Collecting likers/)).toBeHidden({ timeout: 2000 });
  expect(fake.blockCalls).toEqual([]);
});

test('names from Substack are shown as text, never run as HTML', async ({ page }) => {
  const payload = '<img src=x onerror="window.__pwned=1">Troll';
  await fakeSubstack(page, { name: payload });
  await openMenu(page, 'profile');
  await menuItem(page, 'Nuke From Orbit').click();
  await click(page, 'Nah');
  await expect(page.getByText(payload)).toBeVisible();
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(await page.locator('img').count()).toBe(0);
});

test('undo unblocks everyone in range who is blocked, and keeps the target blocked by default', async ({ page }) => {
  const fake = await fakeSubstack(page, { blocked: [10, 12, 13, 2, 99] });
  await openMenu(page, 'profile');
  await menuItem(page, 'Undo Nuke').click();
  await click(page, 'Unblock 3');
  await expect(page.getByText(/^Done\. Unblocked 3\./)).toBeVisible();
  expect(fake.unblockCalls).toEqual([10, 12, 13]);
  expect(fake.blockCalls).toEqual([]);
});

test('undo can also unblock the target', async ({ page }) => {
  const fake = await fakeSubstack(page, { blocked: [10, 2] });
  await openMenu(page, 'profile');
  await menuItem(page, 'Undo Nuke').click();
  await page.locator('.nfo-also').check();
  await click(page, 'Unblock 1');
  await expect(page.getByText(/^Done\. Unblocked 2\./)).toBeVisible();
  expect(fake.unblockCalls).toEqual([10, 2]);
});

test('Cancel blocks nobody', async ({ page }) => {
  const fake = await fakeSubstack(page);
  await openMenu(page, 'profile');
  await menuItem(page, 'Nuke From Orbit').click();
  await click(page, 'Nah');
  await click(page, 'Cancel');
  await expect(page.getByText(/from orbit\?/)).toBeHidden();
  expect(fake.blockCalls).toEqual([]);
});

test('signed out: refuses with a clear message', async ({ page }) => {
  const fake = await fakeSubstack(page, { signedIn: false });
  await openMenu(page, 'profile');
  await menuItem(page, 'Nuke From Orbit').click();
  await expect(page.getByText('You need to be signed in to Substack.')).toBeVisible();
  expect(fake.blockCalls).toEqual([]);
});
