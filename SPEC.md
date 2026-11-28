# Rahel's Games: Project Spec

This is a birthday present for Rahel (birthday: **December 4, 2026**). It is a small collection of ad-free puzzle games that she plays on her iPhone. The games are inspired by mobile games she already plays, but they are our own versions with our own art, names, and theme.

Read this whole file before starting any work. Decisions marked **TBD** have not been made yet, so ask Geordie rather than guessing.

## Goals and priorities

1. The water sort game must be finished, polished, and bug-free by December 4. Everything else is secondary to that.
2. A second game is a stretch goal. It is either the 3D arrow cube or a match-3 game (**TBD**, see below).
3. The whole thing should feel like a real app on her phone, not like a web page.
4. There must be no ads, no coins, no purchases, and no nagging of any kind.

## Platform and hosting

- The project is a static web app (a PWA) hosted on **GitHub Pages** from the `main` branch of `mcruer/rahel`.
- Rahel installs it by opening the link in Safari and choosing **Share → Add to Home Screen**. After that, it opens full-screen from its own icon.
- The app must work offline after the first load. Use a service worker that caches all assets, and bump its cache version on every release so updates actually reach her phone.
- The app needs a web app manifest, an `apple-touch-icon`, a full set of icons, `display: standalone`, and the iOS meta tags for a full-screen, notch-safe layout (`viewport-fit=cover` and safe-area insets).
- Use **plain HTML, CSS, and JavaScript with no build step.** Do not use npm, bundlers, or frameworks. Every file that is committed is a file that gets served. If a library is truly needed (for example, three.js for the cube), vendor a copy into the repo rather than loading it from a CDN, so that offline play keeps working.
- Target device: a recent iPhone running Safari. Test layouts at about 390×844 CSS pixels. Touch is the only input.
- Save progress (current level for each game, settings) in `localStorage`. Wrap every read and write in try/catch.

## Proposed structure

```
index.html          The home screen with the title and a picker for each game
manifest.webmanifest
sw.js               The service worker
icons/
shared/             Shared styles, the feedback button, storage helpers, and the seeded random number generator
water/              The water sort game
cube/ or match/     The second game (TBD)
```

## Game 1: Water sort (required)

### Core rules

- Several bottles each hold up to 4 layers of colour.
- She taps a bottle to select it, then taps a second bottle to pour.
- A pour moves the top colour of the first bottle, along with any matching layers directly beneath it, onto the second bottle. The pour is only allowed if the second bottle is empty or its top colour matches, and only as many layers move as there is room for.
- A bottle that holds 4 layers of one colour is complete. It gets a small celebration and becomes inactive.
- The level is won when every bottle is either complete or empty.

### Levels

- Levels are **generated, not hand-made**, because she is used to playing over a thousand levels.
- Generation must be **seeded by the level number.** Level 37 must always be the same board, so that a feedback note that says "level 37" can be reproduced exactly.
- Every generated level must be **verified solvable** by a solver (breadth-first or depth-first search with state de-duplication) before it is shown. If a candidate board fails, try the next seed derived from the same level number.
- Difficulty should ramp gradually. The number of colours, the number of empty bottles, and the special mechanics below increase as levels go up. The first few levels should be gentle.

### Tools

- **Undo** is free and unlimited.
- **Restart level** is free.
- **Add an empty bottle** is allowed once per level, for free.
- No coins and no shuffle are needed unless Geordie decides otherwise (**TBD**).

### Special mechanics (adapted from her current game)

These are loosely modelled on her game and should be our own take, not copies. They start appearing at higher levels.

- **Stone bottles:** Some bottles start encased in stone and cannot be used. The stone cracks a little each time she completes a colour elsewhere, and it breaks open after a set number of completions.
- **Curtain:** A curtain hides a group of bottles. It lifts after a condition is met, such as completing a certain number of colours.
- **Hidden layers (optional):** Some lower layers show as "?" until they become the top layer.

The solver must account for all of these mechanics when it checks that a level is solvable.

### Feel

- Pouring should be animated, with the bottle tilting and the liquid flowing, and it should feel smooth.
- Completing a bottle and winning a level each deserve a small, satisfying celebration.
- Include sound effects, with a mute toggle in settings. Use haptics where iOS Safari allows them.
- Colours must be easy to tell apart, including for colour-blind players. Consider subtle patterns or symbols as an optional setting.

## Game 2: Stretch goal (TBD which one)

### Option A: 3D arrow cube

- A cube is covered in arrows on all of its faces. She rotates the cube by dragging.
- When she taps an arrow, it slides off the cube along its path if nothing blocks it. If something blocks it, it bumps and returns.
- The level is cleared when all the arrows are gone.
- Levels are generated in reverse: arrows are placed in an order that is known to be removable, so every level is solvable.
- This needs three.js (vendored) and reliable tap detection on a rotating cube. The 3D work is the main risk.

### Option B: Match-3

- She swaps adjacent pieces to make lines of 3 or more, which then clear. Pieces fall, the board refills, and chain reactions cascade.
- Special pieces are created by matching 4, 5, or an L or T shape. Each level has a goal and a move limit.
- If no moves are possible, the board reshuffles automatically.
- **Do not use a candy theme, and avoid any naming or visuals that resemble Candy Crush.** King is aggressive about its trademarks.
- Most of the work is in the "juice": cascade timing, bounces, and effects.

## Feedback button (required)

Rahel needs an easy way to tell us what she doesn't like.

- A feedback control opens a small panel. Its placement is **TBD**: it is either always visible or kept inside a settings menu.
- **Voice input first:** a large microphone button uses Safari's speech recognition (`webkitSpeechRecognition`) to turn her speech into text, which she can review before sending. Whether this works in a home-screen web app on iOS is uncertain, so feature-detect it and handle errors.
- **Fallback:** if speech recognition is unavailable or fails, show a plain text box instead. The iPhone keyboard's own dictation key still works there.
- Every submission automatically includes the game, the level number, the current board state (serialized so it can be reloaded), the app version, and a timestamp.
- **Where the notes go:** submissions are posted silently to a **Google Form**, and responses collect in a **Google Sheet** that Geordie owns. The form's ID and field entry IDs go in `shared/feedback-config.js`. Geordie still needs to create the form (**TBD**), so build with placeholder IDs until then.
- Add a hidden developer option to load a board from a pasted serialized state, so reported problems can be reproduced.

## Personalization

- The app's name is **TBD**. Geordie will choose it.
- Her name appears on the title screen.
- A hidden birthday message is **TBD**. One idea is to unlock it at level 4, for December 4. Keep in mind that the repo is public, so anything in the code can be read by anyone who looks.

## Not allowed

- No ads, analytics, tracking, coins, purchases, or third-party scripts.
- Do not copy art, names, sounds, or other assets from the original games. Make our own.
- Do not use any external network requests other than the feedback submission.

## Working conventions for Claude Code sessions

- Geordie is an experienced R developer but is not a JavaScript or web developer. Explain things in plain terms, and give him copy-paste-ready commands whenever he has to do anything himself.
- Geordie usually works from his iPhone. After each meaningful change, make sure it is deployed so he can test it on his phone, and tell him what to test.
- Keep this spec up to date. When a TBD is decided, replace it with the decision.
- Write commit messages that say what changed for the player, not just what changed in the code.
