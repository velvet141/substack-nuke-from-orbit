// ==UserScript==
// @name         Substack: Nuke From Orbit
// @namespace    https://github.com/velvet141/substack-nuke-from-orbit
// @version      1.3.0
// @description  Adds "Nuke From Orbit" to a Substack profile's dropdown: blocks the profile's visible subscribers and followers, then the profile itself. Includes Undo.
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
  const DELAY_MS = 1500;        // pause between blocks
  const BACKOFF_MS = 30000;     // pause after a 429 (rate limited)

  // ---- mushroom cloud icon (16px, currentColor, matches Substack's lucide icons)
  const MUSHROOM_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
     stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M6.5 11a3.5 3.5 0 0 1-1.2-6.8A4 4 0 0 1 12 2.5a4 4 0 0 1 6.7 1.7A3.5 3.5 0 0 1 17.5 11Z"/>
  <path d="M10 11v6"/>
  <path d="M14 11v6"/>
  <path d="M7.5 14h9"/>
  <path d="M3.5 21.5a4.5 4.5 0 0 1 4.5-4.5h8a4.5 4.5 0 0 1 4.5 4.5Z"/>
</svg>`;

  // ---- helpers -------------------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      ...opts,
    });
    return res;
  }

  async function getJSON(path) {
    const res = await api(path);
    if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
    return res.json();
  }

  function profileHandleFromPath() {
    const m = location.pathname.match(/^\/@([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function usersFromLists(data) {
    return (data?.subscriberLists || [])
      .flatMap((l) => l.groups || [])
      .flatMap((g) => g.users || []);
  }

  // POST /api/v1/blocks/{id}  {type:"block", surface:"profile"}  — what Substack's own Block button sends
  async function blockUser(id) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await api(`/api/v1/blocks/${id}`, {
        method: 'POST',
        body: JSON.stringify({ type: 'block', surface: 'profile' }),
      });
      if (res.ok) return true;
      if (res.status === 429) { await sleep(BACKOFF_MS); continue; }
      return false;
    }
    return false;
  }

  // DELETE /api/v1/blocks/{id}?surface=profile  — what Substack's own Unblock button sends
  async function unblockUser(id) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await api(`/api/v1/blocks/${id}?surface=profile`, { method: 'DELETE' });
      if (res.ok) return true;
      if (res.status === 429) { await sleep(BACKOFF_MS); continue; }
      return false;
    }
    return false;
  }

  // ---- the overlay (confirm + progress) --------------------------------------
  function makeOverlay() {
    const wrap = document.createElement('div');
    wrap.style.cssText = `
      position:fixed; inset:0; z-index:2147483647; display:flex; align-items:center; justify-content:center;
      background:rgba(0,0,0,.45); font:14px/1.45 system-ui,sans-serif;`;
    const box = document.createElement('div');
    box.style.cssText = `
      background:#1b1c1d; color:#eee; border-radius:10px; padding:20px 22px; width:min(420px,90vw);
      box-shadow:0 10px 40px rgba(0,0,0,.5);`;
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    return { wrap, box, close: () => wrap.remove() };
  }

  function button(label, danger) {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `
      margin-left:8px; padding:7px 14px; border-radius:6px; border:0; cursor:pointer; font:inherit; font-weight:600;
      background:${danger ? '#eb5757' : '#3a3b3c'}; color:#fff;`;
    return b;
  }

  // ---- main flow -----------------------------------------------------------
  let running = false;

  async function nuke() {
    if (running) return;
    const handle = profileHandleFromPath();
    if (!handle) return;
    running = true;
    const ui = makeOverlay();
    ui.box.innerHTML = `<b>☢ Targeting @${handle}…</b><div style="opacity:.7;margin-top:6px">Collecting subscribers and followers.</div>`;

    try {
      const me = await getJSON('/api/v1/user/profile/self').catch(() => null);
      if (!me?.id) throw new Error('You need to be signed in to Substack.');
      const myId = me.id;

      const profile = await getJSON(`/api/v1/user/${encodeURIComponent(handle)}/public_profile`);
      const [subs, fols, mySubs, myFols, blockIds] = await Promise.all([
        getJSON(`/api/v1/user/${profile.id}/subscriber-lists?lists=subscribers`),
        getJSON(`/api/v1/user/${profile.id}/subscriber-lists?lists=followers`),
        getJSON(`/api/v1/user/${myId}/subscriber-lists?lists=subscribers`).catch(() => ({})),
        getJSON(`/api/v1/user/${myId}/subscriber-lists?lists=followers`).catch(() => ({})),
        getJSON('/api/v1/blocks/ids').catch(() => ({})),
      ]);

      const already = new Set([...(blockIds.blocks || []), ...(blockIds.blocked || [])]);
      // mutuals = people in the target's audience who also follow or subscribe to you
      const myAudience = new Set([...usersFromLists(mySubs), ...usersFromLists(myFols)].map((u) => u.id));

      const seen = new Set();
      let skippedMutuals = 0, skippedBlocked = 0;
      const targets = [];
      const mutuals = [];
      for (const u of [...usersFromLists(subs), ...usersFromLists(fols)]) {
        if (!u?.id || seen.has(u.id) || u.id === profile.id || u.id === myId) continue;
        seen.add(u.id);
        if (already.has(u.id)) { skippedBlocked++; continue; }
        (myAudience.has(u.id) ? mutuals : targets).push(u);
      }

      // mutuals: ask first
      if (mutuals.length) {
        const noSurvivors = await new Promise((resolve) => {
          const names = mutuals.slice(0, 5).map((u) => `@${u.handle || u.id}`).join(', ')
            + (mutuals.length > 5 ? ` and ${mutuals.length - 5} more` : '');
          ui.box.innerHTML = `
            <div style="font-size:16px;font-weight:700;margin-bottom:8px">☢ Block mutuals too?</div>
            <div><b>${mutuals.length}</b> of @${handle}'s subscribers/followers also follow or subscribe to you:</div>
            <div style="opacity:.7;margin-top:6px;font-size:12.5px">${names}</div>
            <div style="text-align:right;margin-top:16px"></div>`;
          const row = ui.box.lastElementChild;
          const nah = button('Nah');
          const all = button('No Survivors', true);
          nah.onclick = () => resolve(false);
          all.onclick = () => resolve(true);
          row.append(nah, all);
        });
        if (noSurvivors) targets.push(...mutuals);
        else skippedMutuals = mutuals.length;
      }

      // confirm
      const ok = await new Promise((resolve) => {
        ui.box.innerHTML = `
          <div style="font-size:16px;font-weight:700;margin-bottom:8px">☢ Nuke @${handle} from orbit?</div>
          <div>Block <b>${targets.length}</b> subscriber/follower account${targets.length === 1 ? '' : 's'}, then <b>${profile.name || handle}</b>.</div>
          <div style="opacity:.7;margin-top:8px;font-size:12.5px">
            Skipping ${skippedMutuals} mutual${skippedMutuals === 1 ? '' : 's'} and ${skippedBlocked} already blocked.<br>
            Substack only shows the first few hundred of each list, so larger accounts will only be partly covered.<br>
            Takes about ${Math.ceil((targets.length * DELAY_MS) / 60000)} min. Keep this tab open.
          </div>
          <div style="text-align:right;margin-top:16px"></div>`;
        const row = ui.box.lastElementChild;
        const cancel = button('Cancel');
        const go = button('Nuke it', true);
        cancel.onclick = () => resolve(false);
        go.onclick = () => resolve(true);
        row.append(cancel, go);
      });
      if (!ok) { ui.close(); running = false; return; }

      // run
      let stop = false, done = 0, failed = 0;
      ui.box.innerHTML = `
        <div style="font-weight:700;margin-bottom:8px">☢ Nuking @${handle}</div>
        <div class="nfo-status"></div>
        <div style="height:6px;background:#333;border-radius:3px;margin:10px 0;overflow:hidden">
          <div class="nfo-bar" style="height:100%;width:0;background:#eb5757;transition:width .2s"></div></div>
        <div style="text-align:right"></div>`;
      const status = ui.box.querySelector('.nfo-status');
      const bar = ui.box.querySelector('.nfo-bar');
      const stopBtn = button('Stop');
      stopBtn.onclick = () => { stop = true; stopBtn.disabled = true; stopBtn.textContent = 'Stopping…'; };
      ui.box.lastElementChild.append(stopBtn);

      const total = targets.length + 1;
      const render = (who) => {
        status.textContent = `${done + failed}/${total} · ${failed} failed${who ? ` · ${who}` : ''}`;
        bar.style.width = `${((done + failed) / total) * 100}%`;
      };

      for (const u of targets) {
        if (stop) break;
        render(`@${u.handle || u.id}`);
        (await blockUser(u.id)) ? done++ : failed++;
        render();
        await sleep(DELAY_MS);
      }

      let mainBlocked = false;
      if (!stop) {
        render(`@${handle}`);
        mainBlocked = await blockUser(profile.id);
        mainBlocked ? done++ : failed++;
        render();
      }

      status.innerHTML = stop
        ? `Stopped. Blocked ${done}, ${failed} failed. @${handle} was <b>not</b> blocked.`
        : `Done. Blocked ${done}${failed ? `, ${failed} failed` : ''}. @${handle} ${mainBlocked ? 'blocked' : '<b>failed to block</b>'}.`;
      stopBtn.textContent = 'Close';
      stopBtn.disabled = false;
      stopBtn.onclick = () => { ui.close(); if (mainBlocked) location.reload(); };
    } catch (e) {
      ui.box.innerHTML = `<b>Nuke aborted</b><div style="margin-top:6px">${String(e.message || e)}</div><div style="text-align:right;margin-top:12px"></div>`;
      const c = button('Close');
      c.onclick = ui.close;
      ui.box.lastElementChild.append(c);
    }
    running = false;
  }

  // ---- undo: unblock everyone on the target's lists who is currently blocked
  async function undoNuke() {
    if (running) return;
    const handle = profileHandleFromPath();
    if (!handle) return;
    running = true;
    const ui = makeOverlay();
    ui.box.innerHTML = `<b>↺ Checking @${handle}…</b><div style="opacity:.7;margin-top:6px">Collecting subscribers and followers.</div>`;

    try {
      const me = await getJSON('/api/v1/user/profile/self').catch(() => null);
      if (!me?.id) throw new Error('You need to be signed in to Substack.');

      const profile = await getJSON(`/api/v1/user/${encodeURIComponent(handle)}/public_profile`);
      const [subs, fols, blockIds] = await Promise.all([
        getJSON(`/api/v1/user/${profile.id}/subscriber-lists?lists=subscribers`),
        getJSON(`/api/v1/user/${profile.id}/subscriber-lists?lists=followers`),
        getJSON('/api/v1/blocks/ids'),
      ]);
      const blocked = new Set([...(blockIds.blocks || []), ...(blockIds.blocked || [])]);

      const seen = new Set();
      const targets = [];
      for (const u of [...usersFromLists(subs), ...usersFromLists(fols)]) {
        if (!u?.id || seen.has(u.id) || u.id === profile.id || u.id === me.id) continue;
        seen.add(u.id);
        if (blocked.has(u.id)) targets.push(u);
      }
      const targetBlocked = blocked.has(profile.id);

      if (!targets.length && !targetBlocked) {
        throw new Error(`Nobody on @${handle}'s lists is blocked. Nothing to undo.`);
      }

      // confirm
      const choice = await new Promise((resolve) => {
        ui.box.innerHTML = `
          <div style="font-size:16px;font-weight:700;margin-bottom:8px">↺ Undo nuke on @${handle}?</div>
          <div>Unblock <b>${targets.length}</b> of their subscribers/followers.</div>
          ${targetBlocked ? `<label style="display:block;margin-top:10px;cursor:pointer">
            <input type="checkbox" class="nfo-also"> Also unblock <b>${profile.name || handle}</b></label>` : ''}
          <div style="opacity:.7;margin-top:8px;font-size:12.5px">
            This includes anyone on their lists you had blocked before the nuke.<br>
            Takes about ${Math.ceil((targets.length * DELAY_MS) / 60000)} min. Keep this tab open.
          </div>
          <div style="text-align:right;margin-top:16px"></div>`;
        const row = ui.box.lastElementChild;
        const cancel = button('Cancel');
        const go = button(`Unblock ${targets.length}`);
        go.style.background = '#2f7d4f';
        cancel.onclick = () => resolve(null);
        go.onclick = () => resolve({ alsoTarget: !!ui.box.querySelector('.nfo-also')?.checked });
        row.append(cancel, go);
      });
      if (!choice) { ui.close(); running = false; return; }

      const list = choice.alsoTarget ? [...targets, profile] : targets;

      // run
      let stop = false, done = 0, failed = 0;
      ui.box.innerHTML = `
        <div style="font-weight:700;margin-bottom:8px">↺ Undoing @${handle}</div>
        <div class="nfo-status"></div>
        <div style="height:6px;background:#333;border-radius:3px;margin:10px 0;overflow:hidden">
          <div class="nfo-bar" style="height:100%;width:0;background:#2f7d4f;transition:width .2s"></div></div>
        <div style="text-align:right"></div>`;
      const status = ui.box.querySelector('.nfo-status');
      const bar = ui.box.querySelector('.nfo-bar');
      const stopBtn = button('Stop');
      stopBtn.onclick = () => { stop = true; stopBtn.disabled = true; stopBtn.textContent = 'Stopping…'; };
      ui.box.lastElementChild.append(stopBtn);

      const render = (who) => {
        status.textContent = `${done + failed}/${list.length} · ${failed} failed${who ? ` · ${who}` : ''}`;
        bar.style.width = `${((done + failed) / list.length) * 100}%`;
      };

      for (const u of list) {
        if (stop) break;
        render(`@${u.handle || u.id}`);
        (await unblockUser(u.id)) ? done++ : failed++;
        render();
        await sleep(DELAY_MS);
      }

      status.textContent = `${stop ? 'Stopped' : 'Done'}. Unblocked ${done}${failed ? `, ${failed} failed` : ''}.`;
      stopBtn.textContent = 'Close';
      stopBtn.disabled = false;
      stopBtn.onclick = () => { ui.close(); location.reload(); };
    } catch (e) {
      ui.box.innerHTML = `<b>Undo stopped</b><div style="margin-top:6px">${String(e.message || e)}</div><div style="text-align:right;margin-top:12px"></div>`;
      const c = button('Close');
      c.onclick = ui.close;
      ui.box.lastElementChild.append(c);
    }
    running = false;
  }

  const UNDO_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
     stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
  <path d="M3 3v5h5"/>
</svg>`;

  // ---- inject the menu items -----------------------------------------------
  // Only into the menu opened by the profile header's "Profile actions" button.
  let lastTrigger = null;
  document.addEventListener('pointerdown', (e) => {
    lastTrigger = e.target.closest?.('button[aria-label="Profile actions"]') || null;
  }, true);

  // clone an existing item (drops React handlers, keeps Substack styling) and relabel it
  function makeItem(template, svg, text, title, onClick) {
    const item = template.cloneNode(true);
    item.removeAttribute('id');
    item.dataset.nukeFromOrbit = '1';
    item.title = title;
    const iconBox = item.querySelector('svg')?.parentElement;
    if (iconBox) iconBox.innerHTML = svg;
    const label = [...item.querySelectorAll('div')].reverse().find((d) => !d.querySelector('svg') && d.textContent.trim());
    if (label) label.textContent = text;
    item.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // close menu
      onClick();
    }, true);
    return item;
  }

  function inject(menu) {
    if (menu.querySelector('[data-nuke-from-orbit]')) return;
    const items = menu.querySelectorAll('[role="menuitem"]');
    if (!items.length) return;
    const red = items[items.length - 1]; // last item is the red destructive one (Report)
    const plain = items[0];              // first item is a normal one (Copy link)
    red.parentElement.append(
      makeItem(red, MUSHROOM_SVG, 'Nuke From Orbit', 'Block their subscribers and followers, then them', nuke),
      makeItem(plain, UNDO_SVG, 'Undo Nuke', 'Unblock their subscribers and followers', undoNuke),
    );
  }

  new MutationObserver(() => {
    if (!lastTrigger || !profileHandleFromPath()) return;
    const menu = document.querySelector('[role="menu"]');
    if (menu) inject(menu);
  }).observe(document.body, { childList: true, subtree: true });
})();
