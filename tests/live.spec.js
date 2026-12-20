// Live check against the real substack.com, signed out. It blocks nobody.
// It checks that what the script depends on still exists and looks the same:
// the API endpoints and response shapes, the menu buttons, and the React
// internals used to tell which post a menu belongs to.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'substack-nuke-from-orbit.user.js'), 'utf8');
const HANDLE = process.env.LIVE_HANDLE || 'substack'; // Substack's own account: public, active, always has posts

test.describe.configure({ mode: 'serial' });
let profile;

test('API: profile lookup', async ({ request }) => {
  const res = await request.get(`https://substack.com/api/v1/user/${HANDLE}/public_profile`);
  expect(res.status()).toBe(200);
  profile = await res.json();
  expect(typeof profile.id).toBe('number');
  expect(profile.handle).toBe(HANDLE);
});

test('API: subscriber and follower lists', async ({ request }) => {
  for (const list of ['subscribers', 'followers']) {
    const res = await request.get(`https://substack.com/api/v1/user/${profile.id}/subscriber-lists?lists=${list}`);
    expect(res.status(), list).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.subscriberLists), list).toBe(true);
    const users = data.subscriberLists.flatMap((l) => l.groups || []).flatMap((g) => g.users || []);
    expect(users.length, `${list}: no users found in the response`).toBeGreaterThan(0);
    expect(typeof users[0].id).toBe('number');
  }
});

test('API: sign-in check and block list', async ({ request }) => {
  expect((await request.get('https://substack.com/api/v1/user/profile/self')).status()).toBe(401);
  const res = await request.get('https://substack.com/api/v1/blocks/ids');
  expect([200, 401, 403]).toContain(res.status());
});

test('page: menu items appear on the profile and on its posts, and likers load', async ({ page, request }) => {
  await page.goto(`https://substack.com/@${HANDLE}`, { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ content: SCRIPT });

  // profile menu
  const profileBtn = page.locator('button[aria-label="Profile actions"]').first();
  await expect(profileBtn, 'the profile "…" button (aria-label "Profile actions") is gone').toBeVisible({ timeout: 30000 });
  await profileBtn.click();
  await expect(page.locator('[role="menu"] [data-nuke-from-orbit]', { hasText: 'Nuke From Orbit' }),
    'Nuke From Orbit did not appear in the profile menu').toBeVisible();
  await page.keyboard.press('Escape');

  // a post's menu: the item only appears if the script worked out which post it belongs to
  const postBtn = page.locator('button[aria-label="More options"]').first();
  await expect(postBtn, 'no post "…" button (aria-label "More options") on the profile page').toBeVisible({ timeout: 30000 });
  const ctx = await postBtn.evaluate((btn) => {
    const key = Object.keys(btn).find((k) => k.startsWith('__reactFiber$'));
    let f = key && btn[key];
    for (let d = 0; f && d < 60; d++, f = f.return) {
      const p = f.memoizedProps || {};
      if (p.comment?.id && p.comment.handle) return { kind: 'comment', id: p.comment.id };
      if (p.post?.id && p.post.publishedBylines?.[0]?.handle) return { kind: 'post', id: p.post.id };
    }
    return null;
  });
  expect(ctx, "couldn't find the post behind a \"More options\" button in React's internals").not.toBeNull();
  await postBtn.click();
  await expect(page.locator('[role="menu"] [data-nuke-from-orbit]', { hasText: 'Nuke From Orbit' }),
    'Nuke From Orbit did not appear in the post menu').toBeVisible();

  // likers of that post
  const res = await request.get(`https://substack.com/api/v1/${ctx.kind}/${ctx.id}/reactors`);
  expect(res.status()).toBe(200);
  const likers = await res.json();
  expect(Array.isArray(likers)).toBe(true);
  if (likers.length) expect(typeof likers[0].id).toBe('number');
});
