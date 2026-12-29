# ChessProMax

**Cinematic chess.** Two players on one screen, you against Stockfish, or a game online through Lichess. Every move plays out like a *chess edit*: camera dives, slow motion, solid 3D pieces in the dark, fire, lightning, shockwaves, huge captions, bass drops and music. A light Stockfish model in the background judges how serious each move is, and the effects follow its verdict.

It runs in the browser and as an app on Windows, Linux and Android, on anything from a phone to a touch-screen board on the wall.

**[Play it in your browser](https://chesspromaxx.netlify.app)** · **[Download](../../releases/latest)**

![Title screen](docs/screenshots/menu.jpg)

| | |
|---|---|
| ![Checkmate](docs/screenshots/checkmate.jpg) | ![A fork](docs/screenshots/fork.jpg) |
| ![A sacrifice](docs/screenshots/sacrifice.jpg) | ![A promotion](docs/screenshots/promotion.jpg) |
| ![A piece in the air](docs/screenshots/leap.jpg) | ![Evil Gotham asks a question](docs/screenshots/evil-gotham.jpg) |
| ![In a game](docs/screenshots/game.jpg) | ![Game review](docs/screenshots/review.jpg) |

## Play and download

There is nothing to install for the [browser version](https://chesspromaxx.netlify.app); it works on phones, tablets and computers. The apps are on the [Releases](../../releases) page:

| Platform | File | Notes |
|---|---|---|
| Windows 10/11 | `ChessProMax-<version>-windows-x64-setup.exe` | Installer; adds WebView2 if it is missing |
| Windows 10/11 | `ChessProMax-<version>-windows-x64-portable.exe` | One file, no installation |
| Linux x86_64 | `ChessProMax-<version>-x86_64.AppImage` | Make it executable and run it |
| Android 7+ | `ChessProMax-<version>-android.apk` | Allow installs from unknown sources |

```bash
chmod +x ChessProMax-*-x86_64.AppImage
./ChessProMax-*-x86_64.AppImage
```

- The AppImage is built on Debian 12 (glibc 2.36) and runs on Debian 12+, Ubuntu 22.04+, Pardus 23+ and newer distributions. Without FUSE, start it with `--appimage-extract-and-run`.
- **The apps update themselves.** Windows and Linux download signed releases in the background, check them and start with the new version the next time. Android announces a new release on the title screen and installs it with one tap; the download goes on with the app closed, and an install that was cut short picks up from the downloaded file. Updates are also under **Settings → Updates**.
- The Android app is always signed with the same key, so new versions install over old ones.

The interface and the captions are in English by default. Turkish can be chosen in Settings, separately for the interface and for the captions.

## Features

### The game

- **All the rules of chess:** castling, en passant, promotion with a picker, checkmate, stalemate, threefold repetition, the fifty-move rule and insufficient material. A player whose time runs out draws if the opponent has nothing left to mate with.
- **Timed and untimed games:** 1+0, 2+1, 3+0, 3+2, 5+0, 5+3, 10+0, 10+5, 15+10, 30+0, 30+20, your own time or none, with Fischer increment and a low-time warning. A game that was cut off can be resumed.
- **Against the computer:** Stockfish 19 runs on your device with eight levels, from about 800 to 2700. Play White, Black or a random color. It accepts or declines a draw by looking at the position.
- **Face to face:** when a phone or tablet lies on the table between two players, the pieces, captions and cinematics turn to whoever is to move, after the last move has finished playing out. The clock waits meanwhile. This is on by itself on Android and can be turned on in Settings elsewhere.
- **Touch:** tap and tap, or drag; the piece rises a little above your finger.
- **Premoves:** prepare your next move while the computer thinks and it is played the moment your turn comes. A right click, a tap on an empty square or a takeback cancels it.
- **Move history:** look back with ◀ ▶, the arrow keys, the mouse wheel over the board or a click in the move list while the game goes on.
- **Arrows and circles:** right-click for a circle, right-drag for an arrow. Shift or Ctrl draws in red, Alt in blue, Shift+Alt in yellow.

### The edits

- **A judge for every move:** book, brilliant (!!), great (!), best, excellent, good, inaccuracy (?!), mistake (?), blunder (??), miss and forced, from a local Stockfish 19 with four strengths. The thresholds are careful, so a move is rarely called brilliant or a blunder by mistake.
- **Motifs:** forks, royal and family forks, pins, skewers, discovered attacks, discovered and double checks, sacrifices, smothered and back-rank mates, promotions and underpromotions, passed pawns, king walks, first blood and more.
- **An effects director** gives every move a drama score from 0 to 100. Quiet moves stay clean and big moments explode. Each scene is put together from pools of camera moves, color grades, type styles, particles, sounds and ways for a piece to go, so the same motif rarely looks the same twice.
- **Solid pieces:** every piece of every set becomes a real 3D model, made from its drawing while the game loads. It leaves the board, turns in the air with light and shadow on it, and breaks into real fragments when it is taken.
- **Light on the board:** when something big is about to land, the board goes dark and only the piece and its target stay lit. The landing brings the light back.
- **A 3D stage for the big moments:** a reflecting floor, shadows, fog, fire, lightning and a camera with depth of field. A knight burns and changes color, a silhouette opens its eyes in front of the moon, the board breaks up among the stars, and a checkmated king stands in front of the red glow of a blast.
- **Signature scenes and flourishes:** 38 set pieces, among them the rook that sees the king and cuts straight through him, the knight that crosses the board for the queen he loves, the fortress that rises around a castled king, a page of manga, a heart monitor and a VHS rewind. Moments in between get one-second flourishes from more than a million and a half combinations. What played recently stays out for a while, even from one game to the next.
- **Every piece has a story:** the game remembers where a piece came from, what it captured and how long it waited, and tells it on chapter cards. On its first big moment a piece is introduced like a fighter.
- **Eyes and light:** pieces have eyes, measured for every set. When they burn, the light falls on the piece, and a lit square lights the board around it like a lamp.
- **Sound and music:** hundreds of sounds that hit on the same frame as the picture, and adaptive music by Kevin MacLeod that moves between calm, tense, intense and epic.

### After the game

- **Review:** accuracy, counts of every kind of move, the evaluation graph, an automatic highlight reel of the most dramatic moments, a rematch and the PGN.
- **Analysis:** step through the finished game on the board with Stockfish's two best lines at every position, evaluations from White's side, and arrows for the first moves.

### Champions

Thirty winning positions from World Championship games, from Steinitz–Zukertort 1886 to Carlsen–Nepomniachtchi 2021. Take the champion's place and win the game against Stockfish at the level and time you like. Afterwards you see how the champion did it. Every position was checked with Stockfish at depth 24.

### Online with Lichess

- **Sign in** on Lichess's own page, with a link sent to your email (**Passwordless sign-in**), or with a personal token.
- **Invite a friend** by name at any speed from blitz to correspondence, **find an opponent** in rapid or classical, answer invites wherever you are in the game, and continue the games you have in progress.
- **During a game** the clock runs on the Lichess server. Takeback and draw requests, chat, claiming a draw and claiming the win when the opponent has left are all there, and a lost connection comes back by itself.
- **Fair play:** the engine is off while you play. There are no verdicts, no evaluation bar and no effects that hint at what is coming. After the game, analysis turns everything back on.
- **Lichess TV:** watch the channels with every effect, or in a plain view where the pieces just move.

### Just for fun

Both opponents are parodies. They have nothing to do with the real ones, and nothing goes online.

- **ChatGPT:** Stockfish is made to play like a language model that slowly loses track of the board. The game opens properly, gets worse, and then knights teleport, captured queens come back and checkmates are announced that are not there. The opponent keeps a board in its head that drifts away from the real one and finds the best move on the wrong board. It explains itself in a chat, and you answer its objections with **It's legal** or **I'll take it back**.
- **Evil Gotham:** Stockfish at full strength, so the point is to last, not to win. The room goes dark and his portrait watches you; the worse your position, the wider he smiles.
  - He asks questions at the right moment, burns terrible moves off the board with his laser and makes you play again. Get ahead of him and he stops playing fair.
  - Play terribly and he may ask whether you know what a knight is. Sometimes that is not enough for him: he clears the whole board, holds up pieces and squares, and examines you. Then everything goes back exactly to where it was, clocks included, and the game continues.
  - His jumpscares are rare and take turns, and you can turn them off before the game.

### New Year mode

From December 1 to January 6 the game turns to winter by itself, and back again afterwards. Snow falls behind the board and in front of the effects, lies on the squares, gets plowed by sliding pieces, blown away by explosions and melted by light. The menus gather snow that you can wipe off. A holiday piece set, six holiday scenes, music and lights come with it, and a switch in Settings turns it all off.

### Settings

- **Effects:** Clean, Cinematic, Edit mode or your own mix, with sliders for strength and frequency and a switch for every kind of effect.
- **Photosensitive mode:** flashes turn into soft changes of light, nothing strobes, and Evil Gotham's scenes fade in quietly.
- **Graphics quality:** High by default. **Auto** starts at what the device can do and steps down when the frame rate drops; Medium and Low are for slow devices.
- Seven board themes, eight piece sets, separate volumes for music, effects and the interface.

### Shortcuts

| Key | What it does |
|---|---|
| ← / → | Previous or next move (the mouse wheel works too) |
| ↑ / Home, ↓ / End | First position, live position |
| Right click on the board | Circle; drag for an arrow. Shift/Ctrl red, Alt blue, Shift+Alt yellow |
| Space / Esc | Skip ahead in a cinematic (so does a tap) |
| F11 | Full screen |
| Shift+D on the title screen | Demo: Morphy's Opera Game with every effect |
| F3 | Frame rate |

## Building from source

You need Node.js 20.19+, stable Rust, the Linux dependencies of Tauri 2 (`libwebkit2gtk-4.1-dev` and so on), and podman or docker for the AppImage.

```bash
npm install
npm run dev          # development server at http://127.0.0.1:5173
npm run tauri:dev    # in a desktop window
npm test             # all tests (the analysis tests use the real Stockfish)
npm run dist         # AppImage in a Debian 12 container -> release/
```

Pushing a `v<version>` tag publishes a release: GitHub Actions builds every platform and creates the release, then builds the website and pushes it together with `site/netlify.toml` to the `site` branch, which Netlify publishes as it is (`.github/workflows/site.yml`; it can also be run by hand with a tag).

The desktop files are signed with the update key (the secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; the public key is in `src-tauri/tauri.conf.json`), and the release gets the `latest.json` that installed apps read. Without that key, installed desktop apps would not accept new versions, so keep a backup of it.

## Architecture

| Layer | Files |
|---|---|
| Rules, clock, saving | `src/core/` (chess.js; atomic file writes on the Tauri side) |
| Analysis | `src/analysis/` (Stockfish worker, motifs, static exchange evaluation, classification, drama score, opening book) |
| Rendering | `src/render/` (PixiJS 8 on WebGL: stage, camera, board, touch input) |
| Effects | `src/fx/` (toolkit, filters, particles, sequences, director, captions, eyes and light) |
| 3D | `src/fx/solid3d/` (outlines to solids, breaking them up, the renderer: shadows, reflections, fire, sky, depth of field, bloom), `src/fx/solid.ts` (solids over the flat board) |
| Edit library | `src/fx/edits/` (signature scenes, `cine.ts` and `films3d*.ts` for the 3D stage, parts of the flourishes, freshness memory) |
| New Year mode | `src/core/season.ts`, `src/fx/winter/`, `src/fx/edits/signaturesXmas.ts`, `src/ui/uiSnow.ts`, `src/ui/xmasDecor.ts` |
| Computer opponent | `src/analysis/bot.ts` (eight levels, its own worker) |
| ChatGPT and Evil Gotham | `src/gpt/`, `src/evil/` |
| Analysis after the game | `src/analysis/lines.ts` (two lines, its own worker), `src/ui/analysisView.ts` |
| Champions | `src/core/championship.ts`, `src/ui/champions.ts` |
| Lichess | `src/online/` (OAuth PKCE, API and NDJSON streams, session, move sync, fair-play filter), `src/ui/lichessLobby.ts`, `src-tauri/src/links.rs` |
| Sound | `src/audio/` (WebAudio, a two-deck music player, synthesized fallbacks) |
| Interface | `src/ui/` (menu, HUD, settings, game review) |
| Desktop and Android shell | `src-tauri/` (Tauri 2) |

## License and credits

- Code: **GPL-3.0-or-later**, because Stockfish is GPL-3.0. See [LICENSE](LICENSE).
- Chess engine: [Stockfish](https://stockfishchess.org) 19 lite through [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0).
- Piece sets, sounds, music and artwork: every source and license is in [public/assets/CREDITS.md](public/assets/CREDITS.md) and on the **Credits** screen in the game.
- Music: Kevin MacLeod ([incompetech.com](https://incompetech.com)), Creative Commons: By Attribution 4.0.
- The Champions positions come from the public move records of World Championship games.
- Opening names: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- Fonts: Anton, Bebas Neue, Cinzel, Oswald, Inter Tight, JetBrains Mono (SIL OFL 1.1).
