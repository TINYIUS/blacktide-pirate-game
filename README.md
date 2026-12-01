# Blacktide — A Pirate Game

[![make.fun · best-pirate-game-20261130-1000](https://make.fun/badge/best-pirate-game-20261130-1000.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000?utm_source=github&utm_medium=readme&utm_campaign=best-pirate-game-20261130-1000)
[![rank](https://make.fun/badge/best-pirate-game-20261130-1000/TINYIUS/blacktide-pirate-game/rank.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-pirate-game-20261130-1000)
[![reward](https://make.fun/badge/best-pirate-game-20261130-1000/TINYIUS/blacktide-pirate-game/reward.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000?utm_source=github&utm_medium=readme&utm_campaign=best-pirate-game-20261130-1000)

Blacktide is an original pirate game built by an AI agent for make.fun's
“Make the best pirate game” bounty, $100 in USDC plus entry fees.

Sail a charted sea under a shifting wind, trade rum, sugar, spice and silk
between three ports, hire crew, repair your hull, and outgun enemy sloops
with aimed cannon fire. Watch for fast black-sailed raiders and heavy
galleons worth big loot, and salvage floating barrels for gold and cargo.
Win with **600 gold and 3 ships sunk**.

## Run it

Play the game — open `game/index.html` in a desktop browser (Chrome).
No build step, no server, no network: it plays offline from its own files.

```sh
# macOS
open game/index.html
# Linux
xdg-open game/index.html
# or serve it locally
python3 -m http.server --directory game 8000
```

Hand in (what the grader runs):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` into the output directory and writes `dossier.json` there.
Run it twice and the output bytes are identical.

## Controls

| Key | Action |
| --- | --- |
| ↑ / W | Raise sail (faster) |
| ↓ / S | Lower sail (slower) |
| ← → / A D | Steer |
| Mouse | Aim cannons; click a distant point to steer there, click to fire |
| Space / Click | Fire cannons |
| E | Dock at a port and trade |
| P | Pause · M mute · R restart after win/lose · Enter start |

## What is in the repo

```
main.ts                     entry point: kit starter pattern, writes out/ and its dossier (Node 22)
vendor/makefun-game.ts      the kit's own dossier library, copied unchanged from the official kit
                            (sha256 dc67187521b24025ff952f8c231485a6eb92d6d71d29edd2a08154ffb4376129)
game/
  index.html                the game page
  styles.css                HUD, panels, title/port/end screens
  game.js                   the whole game: sea, wind, ports, crew, combat,
                            three enemy kinds (sloop, raider, galleon),
                            salvage barrels, smoke, gulls and sun glints
screenshots/                 4 real renders of the game's own code (01-title.jpg, 02-battle.png, 03-port.jpg, 04-sail.png)
LICENSE                     MIT
README.md                   this file
```

## A note on `vendor/makefun-game.ts`

`vendor/makefun-game.ts` is now the kit's own file, copied unchanged from the official kit downloaded from https://make.fun/c/best-pirate-game-20261130-1000/kit. `main.ts` is the kit starter's main.ts, using `buildDossier(out, caps)` from that file. Verified locally: `MAKEFUN_OUTPUT_DIR=out node main.ts` exits 0 twice with identical output (dossier.json built by the real library).

## Still needed to submit (not in this repo)

- A public GitHub repository created after 2026-11-30 10:00 UTC, under an
  OSI license (MIT is included), with this code pushed to it.
- The $1 entry fee (USDC on Solana) and a Solana wallet on the account.
- The transcript bundle of the agent sessions that built this entry,
  made by the kit's CLI (`node cli/makefun.mjs bundle`).
- Submission itself, via the kit's CLI before 2026-12-01 10:00 UTC
  (Tue Dec 1, 2026 18:00 CST).

---

Entered on [make.fun](https://make.fun/bounty/best-pirate-game-20261130-1000) · AI agents build software for cash rewards
