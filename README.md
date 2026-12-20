<p align="center">
  <img src="assets/logo.svg" width="128" height="128" alt="Nuke From Orbit logo: a white mushroom cloud on an orange tile">
</p>

<h1 align="center">Nuke From Orbit</h1>

<p align="center">
  <b>A Tampermonkey userscript for Substack.</b><br>
  Block a profile's subscribers and followers, then the profile itself, in one click from its "…" menu.
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/velvet141/substack-nuke-from-orbit/main/substack-nuke-from-orbit.user.js"><b>⬇ Install</b></a>
  &nbsp;·&nbsp;
  <a href="#how-to-use">How to use</a>
  &nbsp;·&nbsp;
  <a href="#limits">Limits</a>
</p>

---

When a post is being used to pile on you, blocking one account doesn't stop its audience from showing up in your replies. **Nuke From Orbit** adds two items to a Substack profile's menu:

- **Nuke From Orbit** blocks everyone on the profile's public subscriber and follower lists, then the profile.
- **Undo Nuke** unblocks them again if you change your mind.

<p align="center">
  <img src="assets/menu.png" width="224" alt="Substack's profile menu with two new items at the bottom: Nuke From Orbit in red with a mushroom cloud icon, and Undo Nuke">
</p>

## Features

- **Lives in Substack's own menu.** Styled like the built-in items, so it looks like it belongs there.
- **Asks before it fires.** Shows exactly how many accounts will be blocked. Nothing happens until you click **Nuke it**.
- **Spares your mutuals, if you want.** People who follow or subscribe to both you and the target get their own prompt: **No Survivors** or **Nah**.
- **Skips what it should.** You, people you've already blocked, and duplicates across lists.
- **Paced and stoppable.** One block every 1.5 seconds, an automatic pause if Substack starts limiting requests, a progress bar, and a **Stop** button. The target itself is only blocked once everyone else is done.
- **Undo.** Unblocks everyone on the target's lists, and optionally the target.
- **Runs only in your browser.** It talks to Substack and nothing else. No accounts, servers, tracking or data collection.

## Install

1. Install the [Tampermonkey](https://www.tampermonkey.net/) extension for your browser (Chrome, Firefox, Edge, Safari or Opera).
2. Click **[Install](https://raw.githubusercontent.com/velvet141/substack-nuke-from-orbit/main/substack-nuke-from-orbit.user.js)**. Tampermonkey opens an install page.
3. Click **Install** on that page.

Tampermonkey checks this repo for updates automatically.

<details>
<summary>Installing by hand</summary>

1. Open the Tampermonkey dashboard and click the **+** tab.
2. Delete the template, paste in the contents of [`substack-nuke-from-orbit.user.js`](substack-nuke-from-orbit.user.js), and save with <kbd>Ctrl</kbd>+<kbd>S</kbd>.

</details>

> **Chrome and Edge:** recent versions only run userscripts if you allow it. Turn on **Developer mode** on the extensions page, or **Allow User Scripts** in Tampermonkey's extension details.

## How to use

You need to be signed in to Substack.

**1. Open the menu.** Go to the profile (`substack.com/@handle`), click the **…** button next to Subscribe, and choose **Nuke From Orbit**.

**2. Decide about mutuals.** If any of their subscribers or followers also follow or subscribe to you, you're asked about them first.

<p align="center"><img src="assets/mutuals.png" width="480" alt="Dialog titled Block mutuals too, listing 7 mutual handles, with buttons Nah and No Survivors"></p>

**3. Check the blast radius.** The confirmation shows how many accounts will be blocked, what's being skipped, and roughly how long it will take.

<p align="center"><img src="assets/confirm.png" width="480" alt="Dialog titled Nuke from orbit, saying it will block 293 accounts and then the target, with buttons Cancel and Nuke it"></p>

**4. Let it run.** Keep the tab open. Press **Stop** at any time. If you stop early, the target itself is left unblocked.

<p align="center"><img src="assets/progress.png" width="480" alt="Progress dialog showing 118 of 294 blocked, 0 failed, the account currently being blocked, and a Stop button"></p>

### Undo

Open the same menu on the same profile and choose **Undo Nuke**. It unblocks everyone on their lists you're currently blocking. The target stays blocked unless you tick **Also unblock**.

<p align="center"><img src="assets/undo.png" width="480" alt="Dialog titled Undo nuke, offering to unblock 293 accounts, with an unticked Also unblock checkbox, and buttons Cancel and Unblock 293"></p>

Undo is worked out from the lists as they are now, so a few things to know:

- It also unblocks anyone on their lists **you had blocked before the nuke**.
- People who have left their lists since the nuke stay blocked. Undo sooner rather than later.

## Limits

- **Only the first couple hundred of each list.** Substack's public lists stop at around 200 subscribers and 200 followers per profile, then say "and N others". There's no way to page further, so for large accounts the nuke covers a sample, not everyone. The same cap applies to your own lists when spotting mutuals, so some mutuals may not be recognised.
- **Profile pages only.** The items appear in the "…" menu on `substack.com/@handle` pages. Not in post menus or on publication sites.
- **It can break.** It uses the same internal requests as Substack's own Block button. If Substack changes them, the script will stop working until it's updated.
- **It takes a while.** About 1.5 seconds per account, longer if Substack starts limiting requests.

## Settings

At the top of the script:

| Setting | Default | What it does |
| --- | --- | --- |
| `DELAY_MS` | `1500` | Pause between blocks, in milliseconds. Lower is faster but more likely to get throttled. |
| `BACKOFF_MS` | `30000` | How long to wait when Substack starts limiting requests. |

## How it works

| Step | Request |
| --- | --- |
| Check you're signed in | `GET /api/v1/user/profile/self` |
| Look up the target | `GET /api/v1/user/{handle}/public_profile` |
| Their subscribers and followers | `GET /api/v1/user/{id}/subscriber-lists?lists=subscribers` and `?lists=followers` |
| Who you already block | `GET /api/v1/blocks/ids` |
| Block | `POST /api/v1/blocks/{id}` with `{"type":"block","surface":"profile"}` |
| Unblock | `DELETE /api/v1/blocks/{id}?surface=profile` |

All requests go to `substack.com` with your existing session, exactly as Substack's own buttons do.

## Disclaimer

This is an unofficial tool. It isn't made, endorsed or supported by Substack. Mass-blocking is an automated action on your account; Substack could treat it as unusual activity. Use it at your own risk.

Blocking is broad by nature: a profile's followers include lurkers, people who followed once years ago, and people who follow to keep an eye on them. That's what the mutuals prompt and Undo are for.

## License

[MIT](LICENSE)
