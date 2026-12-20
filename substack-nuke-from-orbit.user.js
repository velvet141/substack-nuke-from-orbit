// ==UserScript==
// @name         Substack: Nuke From Orbit
// @namespace    https://github.com/velvet141/substack-nuke-from-orbit
// @version      1.4.1
// @description  Adds "Nuke From Orbit" to Substack profile and post menus: blocks the author's subscribers and followers (and optionally the post's likers and their audiences), then the author. Includes Undo.
// @author       velvet141
// @homepageURL  https://github.com/velvet141/substack-nuke-from-orbit
// @supportURL   https://github.com/velvet141/substack-nuke-from-orbit/issues
// @updateURL    https://raw.githubusercontent.com/velvet141/substack-nuke-from-orbit/main/substack-nuke-from-orbit.user.js
// @downloadURL  https://raw.githubusercontent.com/velvet141/substack-nuke-from-orbit/main/substack-nuke-from-orbit.user.js
// @icon         https://raw.githubusercontent.com/velvet141/substack-nuke-from-orbit/main/assets/logo.svg
// @match        https://substack.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ---- settings ------------------------------------------------------------
  const DEFAULT_DEGREE = 1;     // preselected degree when nuking from a post (1, 2 or 3)
  const DELAY_MS = 1500;        // pause between blocks
  const FETCH_DELAY_MS = 1500;  // pause between list lookups when collecting degree 3
  const BACKOFF_MS = 30000;     // pause after a 429 (rate limited)

  // ---- icons (16px, currentColor, matching Substack's lucide icons) ---------
  const MUSHROOM_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
     stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M6.5 11a3.5 3.5 0 0 1-1.2-6.8A4 4 0 0 1 12 2.5a4 4 0 0 1 6.7 1.7A3.5 3.5 0 0 1 17.5 11Z"/>
  <path d="M10 11v6"/>
  <path d="M14 11v6"/>
  <path d="M7.5 14h9"/>
  <path d="M3.5 21.5a4.5 4.5 0 0 1 4.5-4.5h8a4.5 4.5 0 0 1 4.5 4.5Z"/>
</svg>`;
  const UNDO_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
     stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
  <path d="M3 3v5h5"/>
</svg>`;

  // ---- helpers -------------------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const who = (u) => (u.handle ? `@${u.handle}` : (u.name || `#${u.id}`));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function duration(ms) {
    const min = Math.max(1, Math.ceil(ms / 60000));
    if (min < 60) return `about ${min} min`;
    const h = Math.floor(min / 60), m = min % 60;
    return `about ${h} h${m ? ` ${m} min` : ''}`;
  }

  function api(path, opts = {}) {
    return fetch(path, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      ...opts,
    });
  }

  // Rate-limit handling shared by every request: show the wait, and let Stop cut it short.
  const STOPPED = Symbol('stopped');
  const rate = { onWait: null, stopped: () => false };

  async function backoff() {
    rate.onWait?.(true);
    for (let t = 0; t < BACKOFF_MS; t += 250) {
      if (rate.stopped()) return false;
      await sleep(250);
    }
    rate.onWait?.(false);
    return true;
  }

  async function getJSON(path) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await api(path);
      if (res.ok) return res.json();
      if (res.status === 429) { if (await backoff()) continue; throw STOPPED; }
      throw new Error(`${path} → HTTP ${res.status}`);
    }
    throw new Error(`${path} → still rate limited, try again later`);
  }

  function usersFromLists(data) {
    return (data?.subscriberLists || [])
      .flatMap((l) => l.groups || [])
      .flatMap((g) => g.users || []);
  }

  // A user's public subscribers + followers (as many as Substack returns; signed out that's ~200 of each).
  // `gap` > 0 fetches the two lists one after the other, to go easy on the rate limit.
  async function audienceOf(userId, gap = 0) {
    const url = (list) => `/api/v1/user/${userId}/subscriber-lists?lists=${list}`;
    let subs, fols;
    if (gap) {
      subs = await getJSON(url('subscribers'));
      await sleep(gap);
      fols = await getJSON(url('followers'));
    } else {
      [subs, fols] = await Promise.all([getJSON(url('subscribers')), getJSON(url('followers'))]);
    }
    return [...usersFromLists(subs), ...usersFromLists(fols)];
  }

  // POST /api/v1/blocks/{id}  {type:"block", surface:"profile"}  — what Substack's own Block button sends
  // DELETE /api/v1/blocks/{id}?surface=profile                   — what its Unblock button sends
  // Returns true, false (failed), or STOPPED (Stop pressed during a rate-limit wait).
  async function setBlocked(id, block) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = block
        ? await api(`/api/v1/blocks/${id}`, { method: 'POST', body: JSON.stringify({ type: 'block', surface: 'profile' }) })
        : await api(`/api/v1/blocks/${id}?surface=profile`, { method: 'DELETE' });
      if (res.ok) return true;
      if (res.status === 429) { if (await backoff()) continue; return STOPPED; }
      return false;
    }
    return false;
  }

  // ---- the overlay -----------------------------------------------------------
  function makeOverlay() {
    const wrap = document.createElement('div');
    wrap.style.cssText = `
      position:fixed; inset:0; z-index:2147483647; display:flex; align-items:center; justify-content:center;
      background:rgba(0,0,0,.45); font:14px/1.45 system-ui,sans-serif;`;
    const box = document.createElement('div');
    box.style.cssText = `
      background:#1b1c1d; color:#eee; border-radius:10px; padding:20px 22px; width:min(460px,90vw);
      box-shadow:0 10px 40px rgba(0,0,0,.5);`;
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    const close = () => {
      rate.onWait = null;
      rate.stopped = () => false;
      wrap.remove();
    };
    return { box, close };
  }

  const COLORS = { red: '#eb5757', grey: '#3a3b3c', green: '#2f7d4f' };

  function button(label, color = 'grey') {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `
      margin-left:8px; padding:7px 14px; border-radius:6px; border:0; cursor:pointer; font:inherit; font-weight:600;
      background:${COLORS[color]}; color:#fff;`;
    return b;
  }

  // Show `html` with a row of buttons; resolves with the clicked button's value.
  function dialog(ui, html, buttons) {
    return new Promise((resolve) => {
      ui.box.innerHTML = `${html}<div style="text-align:right;margin-top:16px"></div>`;
      const row = ui.box.lastElementChild;
      for (const { label, value, color } of buttons) {
        const b = button(label, color);
        b.onclick = () => resolve(typeof value === 'function' ? value() : value);
        row.append(b);
      }
    });
  }

  const title = (t) => `<div style="font-size:16px;font-weight:700;margin-bottom:8px">${t}</div>`;
  const note = (t) => `<div style="opacity:.7;margin-top:8px;font-size:12.5px">${t}</div>`;

  // Progress screen with a Stop button. Returns { set(i, total, text), stopped(), finish(html, onClose) }.
  function progress(ui, heading, color) {
    ui.box.innerHTML = `
      <div style="font-weight:700;margin-bottom:8px">${heading}</div>
      <div class="nfo-status"></div>
      <div style="height:6px;background:#333;border-radius:3px;margin:10px 0;overflow:hidden">
        <div class="nfo-bar" style="height:100%;width:0;background:${COLORS[color]};transition:width .2s"></div></div>
      <div style="text-align:right"></div>`;
    const status = ui.box.querySelector('.nfo-status');
    const bar = ui.box.querySelector('.nfo-bar');
    const stopBtn = button('Stop');
    let stop = false, lastText = '';
    stopBtn.onclick = () => { stop = true; stopBtn.disabled = true; stopBtn.textContent = 'Stopping…'; };
    ui.box.lastElementChild.append(stopBtn);
    rate.stopped = () => stop;
    rate.onWait = (waiting) => {
      status.textContent = waiting
        ? `${lastText} · Substack is limiting requests, waiting ${BACKOFF_MS / 1000} s…`
        : lastText;
    };
    return {
      set(i, total, text) {
        lastText = text;
        status.textContent = text;
        bar.style.width = `${total ? (i / total) * 100 : 0}%`;
      },
      stopped: () => stop,
      finish(html, onClose) {
        rate.onWait = null;
        rate.stopped = () => false;
        status.innerHTML = html;
        stopBtn.textContent = 'Close';
        stopBtn.disabled = false;
        stopBtn.onclick = onClose;
      },
    };
  }

  // ---- collecting the blast radius ------------------------------------------
  // ctx = { handle, post?: { kind: 'post' | 'comment', id } }
  async function gather(ctx) {
    const me = await getJSON('/api/v1/user/profile/self').catch(() => null);
    if (!me?.id) throw new Error('You need to be signed in to Substack.');

    const profile = await getJSON(`/api/v1/user/${encodeURIComponent(ctx.handle)}/public_profile`);
    if (profile.id === me.id) throw new Error("That's you.");

    const [audience, likers, myAudience, blockIds] = await Promise.all([
      audienceOf(profile.id),
      ctx.post ? getJSON(`/api/v1/${ctx.post.kind}/${ctx.post.id}/reactors`) : [],
      audienceOf(me.id).catch(() => []),
      getJSON('/api/v1/blocks/ids').catch(() => ({})),
    ]);

    return {
      me, profile, audience, likers: Array.isArray(likers) ? likers : [],
      myAudience: new Set(myAudience.map((u) => u.id)),
      blocked: new Set([...(blockIds.blocks || []), ...(blockIds.blocked || [])]),
    };
  }

  // Degree picker (only when started from a post). Resolves with 1, 2, 3, or null for Cancel.
  function pickDegree(ui, data, verb) {
    const { profile, likers } = data;
    const def = Math.min(Math.max(DEFAULT_DEGREE, 1), 3);
    const opt = (n, label, detail) => `
      <label style="display:flex;gap:10px;align-items:flex-start;margin-top:10px;cursor:pointer">
        <input type="radio" name="nfo-degree" value="${n}" ${n === def ? 'checked' : ''} style="margin-top:4px">
        <span><b>${n}.</b> ${label}<br><span style="opacity:.7;font-size:12.5px">${detail}</span></span>
      </label>`;
    return dialog(ui,
      title(`☢ How far should the ${verb} reach?`) +
      opt(1, `${esc(profile.name || profile.handle)} and their subscribers/followers`, plural(merge(data, 1, []).length, 'account', 'accounts')) +
      opt(2, '…plus everyone who liked this post', plural(likers.length, 'liker', 'likers')) +
      opt(3, "…plus the likers' own subscribers/followers",
        `can run to thousands of accounts. Looking up all ${plural(likers.length, 'liker', 'likers')} takes at least ${duration(likers.length * 2 * FETCH_DELAY_MS).replace('about ', '')} first, longer if Substack starts limiting requests. You'll see the exact count before anything is blocked.`),
      [
        { label: 'Cancel', value: null },
        { label: 'Next', color: 'red', value: () => Number(ui.box.querySelector('input[name="nfo-degree"]:checked')?.value || 1) },
      ]);
  }

  // Degree 3: fetch each liker's audience. Returns users, or null if stopped.
  async function gatherLikerAudiences(ui, likers) {
    const p = progress(ui, "☢ Collecting likers' subscribers and followers", 'red');
    const out = [];
    for (let i = 0; i < likers.length; i++) {
      if (p.stopped()) return null;
      p.set(i, likers.length, `${i}/${likers.length} likers · ${out.length.toLocaleString()} accounts so far`);
      try {
        out.push(...(await audienceOf(likers[i].id, FETCH_DELAY_MS)));
      } catch (e) {
        if (e === STOPPED) return null;
        /* hidden or deleted profile: skip */
      }
      await sleep(FETCH_DELAY_MS);
    }
    return out;
  }

  // Merge the groups for a degree, deduplicated, labelled by the first group each account appears in.
  function merge(data, degree, likerAudience) {
    const groups = [['audience', data.audience]];
    if (degree >= 2) groups.push(['likers', data.likers]);
    if (degree >= 3) groups.push(['likerAudience', likerAudience]);
    const seen = new Set([data.me.id, data.profile.id]);
    const out = [];
    for (const [group, users] of groups) {
      for (const u of users) {
        if (!u?.id || seen.has(u.id)) continue;
        seen.add(u.id);
        out.push({ ...u, group });
      }
    }
    return out;
  }

  function breakdown(list, handle) {
    const n = (g) => list.filter((u) => u.group === g).length;
    const rows = [
      [n('audience'), `subscribers/followers of @${esc(handle)}`],
      [n('likers'), 'people who liked the post'],
      [n('likerAudience'), 'subscribers/followers of those likers'],
    ].filter(([c]) => c);
    return rows.map(([c, t]) => `<div style="margin-left:6px">· <b>${c.toLocaleString()}</b> ${t}</div>`).join('');
  }

  // ---- nuke ------------------------------------------------------------------
  let running = false;

  async function nuke(ctx) {
    if (running) return;
    running = true;
    const ui = makeOverlay();
    ui.box.innerHTML = `<b>☢ Targeting @${esc(ctx.handle)}…</b>${note('Collecting subscribers and followers.')}`;

    try {
      const data = await gather(ctx);
      const { profile } = data;
      const name = esc(profile.name || ctx.handle);

      let degree = 1;
      if (ctx.post) {
        degree = await pickDegree(ui, data, 'nuke');
        if (!degree) return ui.close();
      }

      let likerAudience = [];
      if (degree >= 3) {
        likerAudience = await gatherLikerAudiences(ui, data.likers);
        if (!likerAudience) return ui.close();
      }

      let skippedBlocked = 0;
      const targets = [];
      const mutuals = [];
      for (const u of merge(data, degree, likerAudience)) {
        if (data.blocked.has(u.id)) { skippedBlocked++; continue; }
        (data.myAudience.has(u.id) ? mutuals : targets).push(u);
      }

      // mutuals: people in range who also follow or subscribe to you
      let skippedMutuals = 0;
      if (mutuals.length) {
        const names = mutuals.slice(0, 5).map((u) => esc(who(u))).join(', ')
          + (mutuals.length > 5 ? ` and ${mutuals.length - 5} more` : '');
        const noSurvivors = await dialog(ui,
          title('☢ Block mutuals too?') +
          `<div><b>${mutuals.length}</b> of the accounts in range also follow or subscribe to you:</div>` +
          note(names),
          [{ label: 'Nah', value: false }, { label: 'No Survivors', color: 'red', value: true }]);
        if (noSurvivors) targets.push(...mutuals);
        else skippedMutuals = mutuals.length;
      }

      // blast radius
      const ok = await dialog(ui,
        title(`☢ Nuke @${esc(ctx.handle)} from orbit?`) +
        `<div>Block <b>${targets.length.toLocaleString()}</b> ${targets.length === 1 ? 'account' : 'accounts'}, then <b>${name}</b>:</div>` +
        breakdown(targets, ctx.handle) +
        note(`Skipping ${plural(skippedMutuals, 'mutual', 'mutuals')} and ${skippedBlocked} already blocked.<br>
          Only accounts Substack lists for you are included. For very large accounts that may not be everyone.<br>
          Takes ${duration(targets.length * DELAY_MS)}. Keep this tab open.`),
        [{ label: 'Cancel', value: false }, { label: 'Nuke it', color: 'red', value: true }]);
      if (!ok) return ui.close();

      // fire
      const p = progress(ui, `☢ Nuking @${esc(ctx.handle)}`, 'red');
      const total = targets.length + 1;
      let done = 0, failed = 0;
      for (const u of targets) {
        if (p.stopped()) break;
        p.set(done + failed, total, `${done + failed}/${total} · ${failed} failed · ${who(u)}`);
        const r = await setBlocked(u.id, true);
        if (r === STOPPED) break;
        r ? done++ : failed++;
        await sleep(DELAY_MS);
      }

      let mainBlocked = false;
      if (!p.stopped()) {
        p.set(done + failed, total, `${done + failed}/${total} · ${failed} failed · @${ctx.handle}`);
        const r = await setBlocked(profile.id, true);
        mainBlocked = r === true;
        if (r !== STOPPED) mainBlocked ? done++ : failed++;
        p.set(total, total, '');
      }

      p.finish(p.stopped() && !mainBlocked
        ? `Stopped. Blocked ${done}, ${failed} failed. @${esc(ctx.handle)} was <b>not</b> blocked.`
        : `Done. Blocked ${done}${failed ? `, ${failed} failed` : ''}. @${esc(ctx.handle)} ${mainBlocked ? 'blocked' : '<b>failed to block</b>'}.`,
      () => { ui.close(); if (mainBlocked) location.reload(); });
    } catch (e) {
      await dialog(ui, `<b>Nuke aborted</b><div style="margin-top:6px">${esc(e.message || e)}</div>`,
        [{ label: 'Close', value: true }]);
      ui.close();
    } finally {
      running = false;
    }
  }

  // ---- undo: unblock everyone in range who is currently blocked ----------------
  async function undoNuke(ctx) {
    if (running) return;
    running = true;
    const ui = makeOverlay();
    ui.box.innerHTML = `<b>↺ Checking @${esc(ctx.handle)}…</b>${note('Collecting subscribers and followers.')}`;

    try {
      const data = await gather(ctx);
      const { profile } = data;
      const name = esc(profile.name || ctx.handle);

      let degree = 1;
      if (ctx.post) {
        degree = await pickDegree(ui, data, 'undo');
        if (!degree) return ui.close();
      }

      let likerAudience = [];
      if (degree >= 3) {
        likerAudience = await gatherLikerAudiences(ui, data.likers);
        if (!likerAudience) return ui.close();
      }

      const targets = merge(data, degree, likerAudience).filter((u) => data.blocked.has(u.id));
      const targetBlocked = data.blocked.has(profile.id);
      if (!targets.length && !targetBlocked) {
        throw new Error('Nobody in range is blocked. Nothing to undo.');
      }

      const choice = await dialog(ui,
        title(`↺ Undo nuke on @${esc(ctx.handle)}?`) +
        `<div>Unblock <b>${targets.length.toLocaleString()}</b> ${targets.length === 1 ? 'account' : 'accounts'}:</div>` +
        breakdown(targets, ctx.handle) +
        (targetBlocked ? `<label style="display:block;margin-top:10px;cursor:pointer">
          <input type="checkbox" class="nfo-also"> Also unblock <b>${name}</b></label>` : '') +
        note(`This includes anyone in range you had blocked before the nuke.<br>
          Takes ${duration(targets.length * DELAY_MS)}. Keep this tab open.`),
        [
          { label: 'Cancel', value: null },
          { label: `Unblock ${targets.length.toLocaleString()}`, color: 'green',
            value: () => ({ alsoTarget: !!ui.box.querySelector('.nfo-also')?.checked }) },
        ]);
      if (!choice) return ui.close();

      const list = choice.alsoTarget ? [...targets, profile] : targets;
      const p = progress(ui, `↺ Undoing @${esc(ctx.handle)}`, 'green');
      let done = 0, failed = 0;
      for (const u of list) {
        if (p.stopped()) break;
        p.set(done + failed, list.length, `${done + failed}/${list.length} · ${failed} failed · ${who(u)}`);
        const r = await setBlocked(u.id, false);
        if (r === STOPPED) break;
        r ? done++ : failed++;
        await sleep(DELAY_MS);
      }
      p.set(done + failed, list.length, '');
      p.finish(`${p.stopped() ? 'Stopped' : 'Done'}. Unblocked ${done}${failed ? `, ${failed} failed` : ''}.`,
        () => { ui.close(); location.reload(); });
    } catch (e) {
      await dialog(ui, `<b>Undo stopped</b><div style="margin-top:6px">${esc(e.message || e)}</div>`,
        [{ label: 'Close', value: true }]);
      ui.close();
    } finally {
      running = false;
    }
  }

  // ---- working out what a menu is for ----------------------------------------
  function profileHandleFromPath() {
    const m = location.pathname.match(/^\/@([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  // A post/Note's ⋯ button: walk up React's internal tree to find the item it belongs to.
  function postContextFor(btn) {
    const key = Object.keys(btn).find((k) => k.startsWith('__reactFiber$'));
    let f = key && btn[key];
    for (let depth = 0; f && depth < 60; depth++, f = f.return) {
      const p = f.memoizedProps || {};
      if (p.comment?.id && p.comment.handle) {
        return { handle: p.comment.handle, post: { kind: 'comment', id: p.comment.id } };
      }
      if (p.post?.id) {
        const author = p.post.publishedBylines?.[0];
        if (author?.handle) return { handle: author.handle, post: { kind: 'post', id: p.post.id } };
      }
    }
    return null;
  }

  // ---- inject the menu items -------------------------------------------------
  let pendingCtx = null;
  document.addEventListener('pointerdown', (e) => {
    const profileBtn = e.target.closest?.('button[aria-label="Profile actions"]');
    const postBtn = e.target.closest?.('button[aria-label="More options"]');
    if (profileBtn) {
      const handle = profileHandleFromPath();
      pendingCtx = handle ? { handle } : null;
    } else if (postBtn) {
      pendingCtx = postContextFor(postBtn);
    } else if (!e.target.closest?.('[role="menu"]')) {
      pendingCtx = null;
    }
  }, true);

  // Clone an existing item (drops React handlers, keeps Substack styling) and relabel it.
  function makeItem(template, svg, text, tip, onClick, red) {
    const item = template.cloneNode(true);
    item.removeAttribute('id');
    item.dataset.nukeFromOrbit = '1';
    item.title = tip;
    const iconBox = item.querySelector('svg')?.parentElement;
    if (iconBox) iconBox.innerHTML = svg;
    const label = [...item.querySelectorAll('div')].reverse().find((d) => !d.querySelector('svg') && d.textContent.trim());
    if (label) label.textContent = text;
    if (red) for (const el of [item, iconBox, label]) if (el) el.style.color = COLORS.red;
    item.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // close menu
      onClick();
    }, true);
    return item;
  }

  function inject(menu, ctx) {
    if (menu.querySelector('[data-nuke-from-orbit]')) return;
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    if (!items.length) return;
    const redItem = items.find((i) => /priority_destructive/.test(i.className));
    const plain = items[0];
    const tip = ctx.post
      ? "Block the author's subscribers and followers (and optionally this post's likers), then the author"
      : 'Block their subscribers and followers, then them';
    items[items.length - 1].parentElement.append(
      makeItem(redItem || plain, MUSHROOM_SVG, 'Nuke From Orbit', tip, () => nuke(ctx), !redItem),
      makeItem(plain, UNDO_SVG, 'Undo Nuke', 'Unblock what a nuke here blocked', () => undoNuke(ctx), false),
    );
  }

  new MutationObserver(() => {
    if (!pendingCtx) return;
    const menu = document.querySelector('[role="menu"]');
    if (menu) inject(menu, pendingCtx);
  }).observe(document.body, { childList: true, subtree: true });
})();
