<p align="center">
  <img src="assets/logo.svg" width="128" height="128" alt="Nuke From Orbit logo: a white mushroom cloud on an orange tile"><br>
  <img src="assets/stratagem.svg" width="226" height="28" alt="Arrow code: down, up, left, down, up, right, down, up">
</p>

<h1 align="center">Nuke From Orbit</h1>

<p align="center">
  <b>A Tampermonkey userscript for Substack.</b><br>
  Block someone's subscribers and followers (and, optionally, everyone who liked their post), then them, from the "…" menu.
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/velvet141/substack-nuke-from-orbit/main/substack-nuke-from-orbit.user.js"><b>⬇ Install</b></a>
  &nbsp;·&nbsp;
  <a href="#how-to-use">How to use</a>
  &nbsp;·&nbsp;
  <a href="#limits">Limits</a>
</p>

<p align="center">
  <a href="https://github.com/velvet141/substack-nuke-from-orbit/actions/workflows/tests.yml"><img src="https://github.com/velvet141/substack-nuke-from-orbit/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
</p>

---

When a post is being used to pile on you, blocking one account doesn't stop its audience from showing up in your replies. **Nuke From Orbit** adds two items to the "…" menu on Substack profiles, posts and Notes:

- **Nuke From Orbit** blocks everyone on the author's public subscriber and follower lists, then the author. Started from a post, it can also take out everyone who liked that post, and their audiences too.
- **Undo Nuke** unblocks them again if you change your mind.

<p align="center">
  <img src="assets/menu.png" width="224" alt="Substack's profile menu with two new items at the bottom: Nuke From Orbit in red with a mushroom cloud icon, and Undo Nuke">
</p>

## Features

- **Lives in Substack's own menus.** On profiles, posts and Notes, styled like the built-in items.
- **Adjustable reach.** From a post, pick how far it goes: the author's audience (the default), plus the post's likers, plus the likers' own audiences.
- **Asks before it fires.** Shows exactly how many accounts will be blocked, and from which group. Nothing happens until you click **Nuke it**.
- **Spares your mutuals, if you want.** People who follow or subscribe to both you and the target get their own prompt: **No Survivors** or **Nah**.
- **Skips what it should.** You, people you've already blocked, and duplicates across lists.
- **Paced and stoppable.** One block every 1.5 seconds, an automatic pause if Substack starts limiting requests, a progress bar, and a **Stop** button. The target itself is only blocked once everyone else is done.
- **Undo.** Unblocks everyone in the same range, and optionally the target.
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

**1. Open the menu.** Either:

- **From the post** (recommended when a post started it): click the **…** on the post or Note and choose **Nuke From Orbit**. The target is the post's author.
- **From a profile:** go to `substack.com/@handle`, click the **…** next to Subscribe, and choose **Nuke From Orbit**.

**2. Pick the reach** (from a post only). Degree 1 is preselected.

| Degree | Blocks |
| --- | --- |
| **1** | The author's subscribers and followers |
| **2** | …plus everyone who liked the post |
| **3** | …plus the subscribers and followers of everyone who liked it |

<p align="center"><img src="assets/degree.png" width="480" alt="Dialog titled How far should the nuke reach, with three options: 1, the author and their subscribers and followers, 293 accounts; 2, plus everyone who liked this post, 87 likers; 3, plus the likers' own subscribers and followers, which can run to thousands of accounts"></p>

> **Degree 3 is big.** Each liker brings their own subscribers and followers, often hundreds, many of whom have nothing to do with the post. The script has to look up every liker first (several minutes), then blocking can take hours. You'll see the exact count before anything is blocked.

**3. Decide about mutuals.** If anyone in range also follows or subscribes to you, you're asked about them first.

<p align="center"><img src="assets/mutuals.png" width="480" alt="Dialog titled Block mutuals too, listing 7 mutual handles, with buttons Nah and No Survivors"></p>

**4. Check the blast radius.** The confirmation shows how many accounts will be blocked from each group, what's being skipped, and roughly how long it will take.

<p align="center"><img src="assets/confirm.png" width="480" alt="Dialog titled Nuke example_troll from orbit, saying it will block 369 accounts, 282 subscribers and followers and 87 people who liked the post, then Example Troll, with buttons Cancel and Nuke it"></p>

**5. Let it run.** Keep the tab open. Press **Stop** at any time. If you stop early, the target itself is left unblocked.

<p align="center"><img src="assets/progress.png" width="480" alt="Progress dialog showing 142 of 370 blocked, 0 failed, the account currently being blocked, and a Stop button"></p>

### Undo

Open the same menu on the same post or profile and choose **Undo Nuke**. From a post, pick the same degree you nuked with. It unblocks everyone in that range you're currently blocking. The target stays blocked unless you tick **Also unblock**.

<p align="center"><img src="assets/undo.png" width="480" alt="Dialog titled Undo nuke, offering to unblock 373 accounts, 286 subscribers and followers and 87 likers, with an unticked Also unblock checkbox, and buttons Cancel and Unblock 373"></p>

Undo is worked out from the lists as they are now, so a few things to know:

- It also unblocks anyone in range **you had blocked before the nuke**.
- People who have left the lists, or un-liked the post, since the nuke stay blocked. Undo sooner rather than later.

## Limits

- **Only what Substack lists for you.** The nuke covers the subscribers, followers and likers Substack returns to your account. Signed out, that stops at around 200 per list and 100 likers per post; signed in it can be more. For very large accounts it may still not be everyone, and the same applies to your own lists when spotting mutuals.
- **substack.com only.** The items appear on `substack.com` (profiles, the feed, Notes), not on publication sites like `name.substack.com` or custom domains.
- **It can break.** It uses the same internal requests as Substack's own Block button, and reads which post a menu belongs to from Substack's page internals. If Substack changes either, the script will stop working until it's updated.
- **It takes a while.** About 1.5 seconds per account, longer if Substack starts limiting requests.

## Settings

At the top of the script:

| Setting | Default | What it does |
| --- | --- | --- |
| `DEFAULT_DEGREE` | `1` | Which reach is preselected when nuking from a post (1, 2 or 3). |
| `DELAY_MS` | `1500` | Pause between blocks, in milliseconds. Lower is faster but more likely to get throttled. |
| `FETCH_DELAY_MS` | `1500` | Pause between list lookups when collecting degree 3. |
| `BACKOFF_MS` | `30000` | How long to wait when Substack starts limiting requests. |

## How it works

| Step | Request |
| --- | --- |
| Check you're signed in | `GET /api/v1/user/profile/self` |
| Look up the target | `GET /api/v1/user/{handle}/public_profile` |
| Their subscribers and followers | `GET /api/v1/user/{id}/subscriber-lists?lists=subscribers` and `?lists=followers` |
| A post's likers | `GET /api/v1/post/{id}/reactors` (Notes: `/api/v1/comment/{id}/reactors`) |
| Who you already block | `GET /api/v1/blocks/ids` |
| Block | `POST /api/v1/blocks/{id}` with `{"type":"block","surface":"profile"}` |
| Unblock | `DELETE /api/v1/blocks/{id}?surface=profile` |

All requests go to `substack.com` with your existing session, exactly as Substack's own buttons do.

## Disclaimer

This is an unofficial tool. It isn't made, endorsed or supported by Substack. Mass-blocking is an automated action on your account; Substack could treat it as unusual activity. Use it at your own risk.

Blocking is broad by nature: a profile's followers include lurkers, people who followed once years ago, and people who follow to keep an eye on them. Degree 3 reaches further still, into the audiences of anyone who liked a post. That's what the default of degree 1, the mutuals prompt and Undo are for.

## License

[MIT](LICENSE)
