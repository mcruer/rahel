# Rahel's Games: Project Spec

This is a birthday present for Rahel (birthday: **December 4, 2026**). It is a small collection of ad-free puzzle games that she plays on her iPhone. The games are inspired by mobile games she already plays, but they are our own versions with our own art, names, and theme.

Read this whole file before starting any work. Decisions marked **TBD** have not been made yet, so ask Geordie rather than guessing. The running list of open tasks is in `TODO.md`.

## Goals and priorities

1. The water sort game must be finished, polished, and bug-free by December 4. Everything else is secondary to that.
2. A second game is a stretch goal. **Decided:** it is the 3D arrow cube (Option A below). Match-3 is not being built.
3. The whole thing should feel like a real app on her phone, not like a web page.
4. There must be no ads, no coins, no purchases, and no nagging of any kind.

## Platform and hosting

- The project is a static web app (a PWA) hosted on **GitHub Pages** from the `main` branch of `mcruer/rahel`. The site address is `https://mcruer.github.io/rahel/`.
- **Deploying (decided):** Claude Code sessions have standing permission to merge their working branch into `main` and push `main` after each meaningful change, so that Geordie can test on his phone right away. Pages must be switched on once in the repo settings (Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`).
- Rahel installs it by opening the link in Safari and choosing **Share → Add to Home Screen**. After that, it opens full-screen from its own icon.
- The app must work offline after the first load. Use a service worker that caches all assets, and bump its cache version on every release so updates actually reach her phone.
- **How releases work:** the version lives in two places, `VERSION` in `sw.js` and `APP_VERSION` in `shared/version.js`, and they must match. Every new file must also be added to the `ASSETS` list in `sw.js`. Run `node tests/check.mjs` before every release, because it checks both of these and also checks that thousands of levels are solvable. An installed app picks up a new version the next time it is opened; mid-level, it waits until the app goes to the background, and the board is saved, so nothing is lost.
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
cube/               The arrow cube game
vendor/three/       A copy of three.js (r170) for the cube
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
- **Since December 3, levels 1 to 3,000 come from a fixed, ordered list** (`water/level-list.js`), placed on a sawtooth by their difficulty score (see "Difficulty cycle" below). Each level is still the same board every time. Past the list, levels are generated on the spot as before.

### Tools

- **Undo** (changed December 3, to send her to the wheel more often): one supply of undos that carries over from level to level. She starts with 5, and the button reads "Undo (4)" and so on. Starting a new level and Restart do not refill it (refilling every level was far too easy, Geordie said). Finishing a level that is a multiple of 5 earns one more undo, and the win card says so. When the supply is empty, the button shows "Undo 🎡", and each undo costs a wheel spin ("Spin for an undo"). While she has fewer than 5, a free undo comes back every 2 hours, up to 5, even with the app closed (decided December 4). Undos she earned or spun for can take her above 5, and then the clock waits until she is below 5 again. At 0, the first tap on Undo says when the next free one comes back ("A free one comes back in 1 h 20 min. Tap Undo again to spin for one now."), and a second tap spins the wheel.
- **Restart level** costs a wheel spin (decided December 3), and it does not give undos back. The button reads "Restart 🎡".
- **Add an empty bottle** is allowed once per level, and it now costs a wheel spin ("Spin for a spare bottle"). The button reads "Spare 🎡" until it is used.
- Boards loaded from the developer tools have no limits.
- No coins and no shuffle are needed unless Geordie decides otherwise (**TBD**).
- Restart asks for a second tap within 2.5 seconds (the first tap says it costs a spin), so the wheel cannot be started by accident. Restart also gives back the spare bottle, which then costs another spin to use.
- Adding the spare bottle is not undone by Undo.

### Special mechanics (adapted from her current game)

These are loosely modelled on her game and should be our own take, not copies. They start appearing at higher levels.

- **Stone bottles:** Some bottles start encased in stone and cannot be used. The stone cracks a little each time she completes a colour elsewhere, and it breaks open after a set number of completions.
- **Curtain:** A curtain hides a group of bottles. It lifts after a condition is met, such as completing a certain number of colours.
- **Hidden layers (optional):** Some lower layers show as "?" until they become the top layer.

The solver must account for all of these mechanics when it checks that a level is solvable.

### How it is built (decided in the first build session)

- **Code:** `water/logic.js` holds the rules, the solver and the generator, with no screen code. `water/render.js` draws everything on a canvas. `water/game.js` handles taps, animation, sounds and menus.
- **Difficulty curve:** level 1 has 2 colours, level 2 has 3, levels 4 to 5 have 4, and the count rises in steps to 12 colours at level 141. Every level has 2 empty bottles. From level 12, about one level in six is an easier "breather" level with one colour fewer.
- **Mechanics schedule:** stone first appears at level 15, the curtain at level 30, and mystery layers at level 45. Each first appearance is a slightly easier level with an explanation card. After that, each mechanic shows up on roughly a quarter to a third of levels. Until level 70, a level has at most one mechanic.
- **Stone (our take):** the stone shell is slightly see-through, so the colours trapped inside are faintly visible. A badge shows how many more finished colours it needs. A stone can cover a filled bottle or an extra empty bottle.
- **Curtain (our take):** a velvet curtain covers 2 or 3 neighbouring bottles in the top-left, with a badge that counts down. Its contents are completely hidden until it lifts.
- **Mystery layers:** on these levels, every layer except the top one of each bottle shows "?". A revealed layer stays revealed, even after Undo.
- **Levels are frozen:** the generator is versioned (`GEN_VERSION` in `water/logic.js`), and `tests/check.mjs` checks the exact boards of levels 1, 37 and 500. Changing the generator after launch changes every level, so a feedback note about "level 37" would no longer match. Avoid this after December 4.
- **Stuck hint:** when no useful pour is left, or the solver proves the board can no longer be finished, a gentle message suggests Undo or the spare bottle.
- **Quick taps:** taps on a bottle that is still finishing a pour are queued, not dropped, so fast play feels responsive.
- **Progress:** the current level and the board in progress (with its undo history) are saved after every move, so closing the app never loses progress.
- **Haptics:** iOS Safari has no vibration API. The game uses the iOS 18 "switch" checkbox trick, which only works during a tap, so it buzzes when she selects and pours but not on the later celebration.

### Measuring difficulty (decided with Geordie, being tested)

- **The measure (decided December 1, revised the same day):** a single score, **trial and error**: how many pours (counting undone ones) a tidy simulated player with unlimited undo needs to finish. The player tries pours in a sensible order (finishing a colour first, then pouring a whole run onto the same colour, then any pour onto the same colour, and an empty bottle last, random among equals) and never tries the same position twice. The score is the middle of 45 tries. Higher is harder. The fewest pours that finish the level breaks ties. `tests/water-difficulty.mjs` prints it.
- **Why this one:** the first choice, how often careless players (random sensible pours, no undo) finish, stops working from about 10 colours, where almost none finish. Geordie preferred one measure that works everywhere over switching measures by board size. Trial and error works at every size and agrees closely with careless success where that works (a rank correlation of about 0.83 within the same number of colours). With 45 tries it is stable: re-running it with new random players gives nearly the same ranking (0.90 to 0.97 within each number of colours, where 15 tries gave only 0.50 at 7 colours). The script still prints careless success as a cross-check.
- **Simple board features (December 1, 200 random boards at 7, 9 and 11 colours):** none come close to the simulation. The best is how many different colours sit at the bottoms of bottles: more different bottom colours makes a board easier (rank correlation about −0.3 with trial and error), because each such bottle can become that colour's home. Unbroken colour stretches per bottle are a weak sign of difficulty at 7 and 9 colours (0.3 to 0.4) and none at 11. Different colours per bottle is weaker still (0.1 to 0.3).
- **What the current levels look like (levels 20 to 150, before any change):** boards with the same number of colours vary a lot by luck. At 8 colours, between 6% and 64% of careless players finish. At 10 colours, between 0% and 44% finish, and trial and error ranges from 35 to 196 pours. The generator does not choose between boards today: it keeps the first solvable one. One surprise: the curtain's first level (30), which is meant to be easier, scores as one of the hardest 7-colour levels.
- **Empty bottles (measured on random boards):** the number of empty bottles changes difficulty a lot, as Geordie suspected. With 3 empty bottles, a 12-colour board is about as forgiving as a 7-colour board with 2 (58% of careless players finish). With 1 empty bottle, boards are only possible with few colours (about 30% of random 5-colour boards and 13% of 7-colour boards can be finished; none tested at 9 or more), and those are as hard as 11 or 12 colours with 2 empty bottles. Geordie would like the number of empty bottles to vary through the game for variety.
- **Blind test (December 1):** Geordie played pairs with the same number of colours without knowing the scores. He found level 39 harder than 51 and level 112 harder than 126, matching the score both times. The third pair first landed on a level with mystery layers by mistake. On a replay, he found level 129 much harder than 140, matching the score. All three pairs matched. His note on mystery layers stands on its own: they make a level feel more like luck than thinking. The measures do not capture that, because the simulated players are not affected by hidden colours. If Hard levels are chosen by score, mystery layers should be counted separately.
- **Seeing the score while playing (December 1):** Water Sort's developer tools have a "Show difficulty" switch. With it on, the end-of-level card shows the level's score, how it compares with all of levels 12 to 160 (the score means the same amount of work whatever the number of colours, so levels are compared across all colour counts, as decided December 1), and how often careless players finish. The score is worked out in the background when the level starts (`water/difficulty.js`, `water/difficulty-worker.js`), and is the same number `tests/water-difficulty.mjs` prints for that level. Decided December 4: the score stays a developer-only switch for launch, so Rahel never sees it.
- **Next step:** done December 3, see "Difficulty cycle" below.

### Difficulty cycle (decided December 3, built)

Geordie's decisions: copy the cube's cycle, use the existing mechanics for now, and give mystery levels a fixed bump.

- **Cycles of ten levels,** as in the cube: difficulty climbs through each run of ten to a **Hard level** on every tenth level (10, 20, 30, ...), then drops back to a breather. Hard levels are labelled the same way as the cube's: a red level pill reading "Level 30 · Hard", a short "Hard level" banner when it starts, and "Hard level 30 complete!" on the win card.
- **How the levels were placed:** `tests/build-water-levels.mjs` made several candidate boards for every level (40 for Hard levels), mixing 4 to 12 colours, 1 to 3 empty bottles, and stone, curtains and mystery layers. It scored every candidate with the trial-and-error score and gave each level the candidate closest to its target, with small penalties for repeating the previous level's make-up. The result is the fixed list in `water/level-list.js`, which also stores each board's score. Re-running the script gives the same list. It caches scores in `tests/.water-pool.json` (not committed), so changing only the targets is quick.
- **The target curve:** a trend that rises from about 22 at level 12 to about 70 at level 150 and about 260 at level 3,000 (22 × (level / 12)^0.45). Within each cycle, the first level is at 0.6 times the trend, rising to 1.25 times at the ninth level. The Hard level is at 1.7 times the trend at level 10, growing to 2.5 times from level 100.
- **Variety:** colour counts stay near the old schedule (4 to 7 early, 9 to 12 from level 141), with 3 empty bottles allowing two extra colours ("big and easy"). Boards with one empty bottle and 5 to 7 colours ("small and nasty") stay in the mix all game.
- **Mechanics** keep their old odds. Their first appearances, which show the explanation card, are stone at level 15, curtains at level 32 (moved from 30, which is now a Hard level), and mystery layers at level 45. First appearances aim at an easy board.
- **How well it fits (measured on the built list):** in levels 8 to 200, half the levels are within 6% of their target score, and in levels 201 to 500, within 10%. Hard levels are harder than every other level in their cycle in 291 of the 300 cycles. Past about level 1,000 the fit loosens (half within 17 to 22%), because every board there already has 10 to 12 colours and 2 empty bottles, so there is less to vary. Those levels can be rebuilt long before she reaches them, for example once new mechanics exist.
- **Mystery bump:** mystery boards count as 30% harder than their score when they are placed (`MYSTERY_BUMP` in the build script). Geordie can tune this by feel.
- Levels 1 to 7 are the original gentle boards.
- A board in progress from before the list is dropped once, and that level starts fresh.

### Parked: new mechanics (discussed December 1; the ordering part was built December 3)

Geordie asked to pause this on December 2 and come back to it. Nothing below is built yet. It records where the discussion got to.

**How levels would be ordered (agreed in principle).**
1. Generate a large pool of random boards that mix every lever: 1 to 3 empty bottles, any number of colours, and any mix of mechanics.
2. Score every board with the trial-and-error score (see Measuring difficulty).
3. Lay out a target curve: a sawtooth whose peaks rise over the game, with breathers after each peak.
4. Fill each level number with a board whose score fits the curve, using variety rules to choose between boards with similar scores. The rules are: no same mix of features twice in a row, rotate between "big and easy" and "small and nasty", and space out each mechanic's first appearance. Geordie wants as much variety as possible all the way through.
5. Do this ahead of time and ship it as a fixed list of about 3,000 levels (a few hundred kilobytes). Past the end of the list, levels are generated on the spot. Level numbers stay frozen because each level is an entry in the list.

Consequences that were discussed:
- Colour count is no longer tied to level number. Early levels still start small so she can learn.
- The score is comparable across colour counts (decided). Bigger boards score higher partly because they need more pours, which counts as real work. Breathers that look big come from big boards that score low, such as 12 colours with 3 empty bottles.
- The spare bottle would be scored as unused, so it stays a safety valve on top of the planned difficulty.

**Empty bottles (measured).** Three empty bottles make a 12-colour board about as forgiving as a 7-colour board with two. One empty bottle is only possible with few colours (about 30% of random 5-colour boards and 13% of 7-colour boards can be finished, none at 9 or more), and those are as hard as 11 to 12 colours with two. Geordie wants the number of empty bottles to vary through the game.

**Mystery layers and the score (open).** The simulated player never looks below the top layer, so a mystery level scores exactly the same as the same board with every layer visible. What makes mystery levels harder for a person is losing the ability to plan with visible buried layers, which Geordie felt as luck. (Geordie asked whether the player could forget revealed layers after an undo. That would change nothing, because the player never uses them.) The two options are:
1. A planning player that looks a move or two ahead using buried layers. Score each mystery board with and without seeing hidden layers, and use the difference as the mystery bump. Claude recommended this one.
2. A fixed bump set by Geordie playing mystery levels next to visible levels with similar scores.
Separately, the game rule that a revealed layer stays revealed after Undo was kept for now, because peeking with Undo softens the luck.

**New mechanics brainstormed (none chosen yet).** Each was judged on fun, clarity on a phone, whether the solver and scorer can handle it, and cost.
- Strong candidates: bottles of different sizes (3 to 6 layers), labelled bottles that accept only one colour, a move limit or a softer "par" star, ice layers that thaw after finished colours, and corks that pop after a number of pours.
- Fun but risky: heavy and light liquids (sludge sinks and oil floats), chameleon layers that take the colour they land on, and bottles that flip upside down.
- Variety without a new mechanic: bottles that start partly full, and rare "monster" levels with more than 12 colours.
- Claude suggested labelled bottles, ice layers and bottles of different sizes, maybe with par as a star rather than a hard limit, and leaving the risky ones for after the birthday.

**Questions still open for Geordie:**
- Which new mechanics to add.
- A move limit with failure, a soft par star, or neither.
- Decided December 3: use the fixed list of 3,000 levels, copy the cube's ten-level cycle with labelled Hard levels, and give mystery layers a fixed 30% bump for now (the planning player stays an option).
- Whether Water Sort gets hearts and lives. (For now, December 3, it has wheel spins for undos and the spare bottle instead.)

Every new mechanic has to be generated, scored and tested before it can be placed in the order. After launch, only levels she has not reached yet should change: her current and past levels must stay the same.

### Feel

- Pouring should be animated, with the bottle tilting and the liquid flowing, and it should feel smooth.
- Completing a bottle and winning a level each deserve a small, satisfying celebration.
- Include sound effects, with a mute toggle in settings. Use haptics where iOS Safari allows them.
- Colours must be easy to tell apart, including for colour-blind players. Consider subtle patterns or symbols as an optional setting.

## Game 2: Stretch goal (decided: the 3D arrow cube)

### Option A: 3D arrow cube (being built)

These rules were decided from Geordie's screenshots of Rahel's game (November 28, 2026).

- The cube is solid. Each of its six faces is an N×N grid of cells, and the cube is covered in long, bendy arrows drawn along the cells. An arrow can bend around an edge onto the next face.
- She turns the cube by dragging (with a little momentum after a flick) and zooms with a pinch. Every cube starts showing the whole cube (decided by Geordie). Bigger cubes allow a deeper pinch zoom (up to about 5× at 20×20, where cells are about 25 points wide), turning slows down while zoomed in, and the bars get a dark backing so they stay readable over the cube. Cubes bigger than 12×12 use sharper face pictures (1536 pixels instead of 1024).
- When she taps an arrow, it slides head first along its own path. A normal arrow leaves where its head's straight line meets the edge of its face, so it only needs that line to be clear.
- **Yellow arrows** (from level 21 on cubes and level 25 on shapes) must travel all the way around the cube before they leave, so the whole ring of cells ahead of the head, over every edge, must be clear. A card explains them the first time.
- If something is in the way, the arrow slides up to it, bumps, slides back, and **turns red** (and stays red). The arrow it hit flashes.
- **Red arrows have no limit for now** (decided). The game counts them (`mistakes` in the saved board), so a limit can be added later. Geordie has ideas for this, such as family photos to look at instead of ads (**TBD**).
- The level is cleared when every arrow is gone. A counter under the level number shows how many arrows are left.
- Removing an arrow never blocks another, so she can never get stuck. That is why there is no undo.
- Hint (limited December 3, with the same rules as Water Sort's undos, because a free, unlimited hint would undo the hard levels): one supply of hints that carries over from level to level. She starts with 5, and the button reads "Hint (4)" and so on. Finishing a level that is a multiple of 5 for the first time earns one more, and the win card says so. While she has fewer than 5, a free hint comes back every 2 hours, up to 5, even with the app closed (decided December 4, the same as Water Sort's undos). When the supply is empty, the button shows "Hint 🎡". The first tap says when the next free one comes back, and a second tap spins the wheel for one ("Spin for a hint"). A hint makes one arrow that can leave right now glow gold, choosing one that is on screen near the middle. If none is in view, the cube turns to bring one to the centre. Restart costs a wheel spin (December 3, as in Water Sort) and asks for a second tap first, which says so. It never costs a life.
- **Levels:** generated in reverse and seeded by the level number. The first arrow placed is the last to leave, and each new arrow only needs a clear line among the arrows already placed, so every level can be cleared. Yellow arrows are placed first. After that, a second pass grows existing arrows at their tails into any gaps, which covers about 90% of the cube even at 20×20 (an arrow may only grow into a cell if it leaves before every arrow whose path crosses that cell, so levels stay solvable). Faces grow from 3×3 at level 1 to 12×12 at level 100, then to 20×20 at level 200 (Rahel's game goes to about 20×20). A 20×20 level has roughly 300 arrows. Arrows get longer and bendier, and wrap around edges more often, as levels go up. `tests/check.mjs` checks 600 levels and the exact board of level 37 (the cube generator has its own `GEN_VERSION` in `cube/logic.js`).
- **Difficulty (tuned November 29 after comparing with Rahel's game):** the generator compares several candidate arrows for each placement and keeps the most tangled one: it prefers arrows that land in the path of an arrow nothing blocks yet, arrows that bend over edges, and arrows that do not point the same way as their neighbours. From level 20, arrows whose head sits at an edge pointing straight off (obvious giveaways) are strictly limited. A last pass fills cells that are in no arrow's path with arrows that leave last of all, which keeps the cube about 88% covered. Measured at levels 100 to 230, compared with before: about 27% of arrows free at the start (was about 47%), 4 to 9% obvious giveaways (was 45 to 49%), 12 to 29 rounds to clear (was 4 to 8), and 30 to 54% of arrows crossing an edge (was 15 to 26%). Early levels stay close to random, so they stay easy. Playing with random free taps, about 20 to 29% of the remaining arrows can be tapped at any moment on average (it was 44 to 60%). `tests/difficulty.mjs` prints all of these measurements. Counting distinct solutions was considered and rejected: any order of free taps clears the board, so the count is astronomical for every level and says nothing about difficulty.
- **Look (our own):** a cream cube on the app's dusk background. **Arrows are black by default** (decided by Geordie), with red for mistakes and yellow for loop arrows. A "Colourful arrows" switch in the cube's settings gives each arrow one of eight colours instead. There are no grid dots on the faces (removed because they made the lines too easy to read).
- **Developer tools for testing (hidden; tap the version number in Settings five times):** "Clear all but yellow" removes every other arrow instantly, "Finish level" clears the level, and an "Easy levels" switch builds untangled boards like before the difficulty change (the level number then shows "(easy)").
- **Code:** `cube/logic.js` holds the rules, the surface grid for any block shape, and the generator. `cube/game.js` draws everything with three.js (vendored in `vendor/three/`, version r170), with every arrow as a 3D ribbon.

### Difficulty cycle (decided November 30)

- **Cycles of ten levels (decided by Geordie):** difficulty climbs through each cycle to a **Hard level** on every tenth level (10, 20, 30, ...), then drops back for the next cycle. Hard levels are labelled: the level pill turns red and reads "Level 30 · Hard", a short "Hard level" banner shows when it starts, and the win card says "Hard level 30 complete!".
- **How it is controlled:** each level has a cap on how many arrows nothing blocks (`freeCap` in `cube/logic.js`). While building, every new arrow must block enough others to stay within the cap, so at any point of play only about that many arrows can be tapped. The cap is loose at the start of a cycle (2.5 times the hard level's cap) and tightens to 1.2 times it on level 9 of the cycle. Hard levels tighten over the whole game towards `HARD_PEAK` = 2. Caps start at level 5.
- **Shapes (decided: either):** levels ending in 5 are shapes (alternating plus sign and stairs), and hard levels alternate between a cube (10, 30, 50, ...) and a shape (20, 40, 60, ...).
- **Peak strength (changed December 3, "not hard enough yet; we want her to hit the wheel"):** the hard-level cap is 6 at level 10, 4 at level 20, 3 at levels 30 and 40, and 2 from level 50 on. Ordinary levels are tighter too (for example, level 11 has a cap of 14, level 19 has 5). Measured: level 30 starts with 3 free arrows, level 50 with 2, and level 110 with 2. This changed every cube level (`GEN_VERSION` 6), which is fine before launch. These numbers are a first stab for Geordie to dial in.
- **Tightening after building:** on capped levels, a final pass works through the "waves" of play (the arrows free at the start, then those freed once they have gone, and so on) and shrinks any wave bigger than the cap. It reverses arrows (same cells, so coverage is unchanged), grows a neighbour's tail into a free arrow's empty line, adds a small new blocked arrow in that line, or, as a last resort, removes a short arrow (at most about 2% of the surface). Each change is kept only if the level can still be cleared (checked as "no circle of arrows waiting on each other") and the waves get closer to the cap. On capped levels, edge giveaways are limited to half the cap.
- **Where it stands (measured):** small and medium hard levels meet the cap (level 30: 3 free at the start, about 2 to 3 while playing; level 50: 2 and about 2). Big boards still cannot fully: level 100 has 7 free at the start and about 3 while playing; level 210 has 15 at the start and about 4 while playing (it was 23 and 12). The stubborn free arrows on big boards are long "keystone" arrows that many others wait on; re-routing them would be the next step.
- **Background building:** levels are built by a background worker (`cube/worker.js`), so the screen never freezes, and the next level is built while she plays (a big level then appears in about 0.2 seconds). If building takes more than a moment, a "Building the level…" message shows. If the worker cannot run, levels are built directly.

### Lives and the reward wheel (decided and built, December 1)

Geordie wants real friction, in the style of games like this (some frustration, and a reason to stop at night). Standard model, decided:

- **Hearts (changed December 3):** 2 per level (it was 3), shown next to the arrow count. Every blocked tap costs a heart. Running out shows an "Out of hearts" card: spin the wheel to keep going (up to 3 times per level, and the card says how many spins are left; the board is kept and the hearts refill), or start again, which uses a life. The idea is that she lands on the wheel often, because most of it is fun.
- **Lives:** 5. One comes back every 30 minutes, even while the app is closed. Restart costs a wheel spin instead of a life (changed December 3), so it is not a free way round either. The home screen shows lives and the time to the next one.
- **Out of lives:** a screen with a countdown to the next life, a button to spin the wheel for a life (up to 3 times a day), and links to Water Sort and Home. Water Sort has no lives.
- **The wheel** (`shared/wheel.js`): **it always looks the same (decided December 4):** five equal slices, named Family 📸 (family photos), Weird 🤖 (the AI-ified photos, from the Drive folder "Strange"), Cute 🐱 (cat photos), Rabbit Hole 🐇 (the stories) and Yucky 🚽. Changing the wheel's shape as the odds change would be confusing, so the odds are set separately from the drawing: Family 17.5%, Weird 17.5%, Cute 25% and Rabbit Hole 40%. **Yucky stuff** takes an equal share from each of three groups (Family and Weird together, Cute, and Rabbit Hole). It is 0% until she has landed on every other kind at least once, then 20% until she has landed on it 3 times, and 3% after that. At 20%, the others are Family 14.2%, Weird 14.2%, Cute 18.3% and Rabbit Hole 33.3%. At 3%, they are 17%, 17%, 24% and 39%. Only the names she sees changed: the code still calls them `family`, `strange`, `cats` and `weird`, and the Drive folders keep their names. Affirmations were taken off on December 4 until Geordie has written some (the category still exists in `shared/rewards.js`, so a slice can be added back). Landings are counted on the phone (`wheel.landed`). Test spins from the developer tools use the 20% yucky stage and are not counted. She spins it by swiping (there is no Spin button): the wheel follows her finger while she drags, and when she lets go it carries on in that direction at that speed, with a harder swipe giving more turns (2 to 8) and a longer spin (3.5 to 6 seconds). A swipe that is too gentle does not count, and the wheel asks for a bigger one. The slice is still chosen fairly first and the spin is aimed at it. Ticks as it passes each slice, a chime on a prize, and on "yucky stuff" a womp-womp and deflating whistle of our own (not the TV show's sound or name), with a shake. After the reward shows, Continue unlocks after a countdown. Each kind of reward works differently (decided December 2):
  - **Family, cat and strange photos** (changed December 4, after Geordie tried the earlier versions) come as a run of up to 15 different photos, shown full-screen on black like the Photos app, with see-through buttons floating on top (a single tap hides or shows them). First a quick preview swipes backwards by itself from the last photo to the first, about 0.6 seconds each (about 9 seconds in all). Then she has to swipe forwards through every photo to the last one before "Back to the game" unlocks. The button counts down ("Swipe through 7 more"), and a bar at the top fills as she goes. Going back does not count against her. After that she can keep browsing, pinch to zoom, drag a zoomed photo, and double-tap to zoom in or out. The photos all load first (photos still not loaded after 10 seconds are left out). If a category has only one photo, it shows for 4 seconds, then is zoomable in the same way. The viewer is `shared/photo-viewer.js`, and it handles all the gestures itself because the app turns off the browser's own zooming.
  - **Weird stories** wait about a tenth of a second per word, between 2 and 30 seconds (so a 300-word story waits 30 seconds, about half its reading time), and a story longer than the screen has to be scrolled to the end. The button says "Read to the end" until it is. There are 200 built-in stories of 317 to 482 words each (written and fact-checked by a separate session with web access, December 3), so in practice every story waits the full 30 seconds.
  - **Yucky stuff** is a round to play (`shared/yucky.js`). Yucky photos flick by, each for a random 0.35 to 0.7 seconds. After every 4 to 8 photos, a prisoner appears behind bars with a message ("FREE ME!", "LET ME OUT!", "I didn't do it!", "Not the bathrooms again!", "Get me out of here!", "Tap me, quick!"). Tapping while it shows frees it. The first prisoner shows for 0.45 seconds, and each appearance (freed or not) makes the next one stay 0.2 seconds longer, up to 1.5 seconds. A tap up to 0.15 seconds late still counts. She has to free 3 prisoners, and each tap when no prisoner is showing adds one more, up to 6. The Continue button shows "Freed 1 of 3" and so on, and unlocks when everyone is free. The photos load before the round starts (a smaller size, so they load quickly), and the round is skipped with a message if they will not load. The prisoner's picture is any photo in the main Drive folder whose name starts with "Prisoner". Until Geordie adds one, a pleading-face placeholder stands in. Nothing repeats until everything in a category has been seen. Weird stories have a "Down the rabbit hole" button (decided December 1) that opens more about the story in Safari, over the app: every built-in story has its own checked link to a page that goes deeper than the story (mostly Wikipedia, plus magazines and museums). Stories added through the Sheet without a link fall back to a web search for the title.
- **Content** (`shared/rewards.js`): weird stories are built in (`shared/stories.js`, our own retellings of well-documented strange, gross, morbid or wacky things), so the wheel always works offline. Everything else comes from Geordie's Google Drive (decided: an exception to the "no network requests" rule): one main folder, shared as "anyone with the link can view", containing folders Family, Cats, Strange and Yucky (photos) and Google Sheets Affirmations (column A) and Stories (title in A, story in B, and an optional rabbit-hole link in C; without one, the button searches the web for the title). New files appear in the game within about six hours, with no app update. Folders can hold any number of photos: the game reads Drive's list page by page (Drive gives at most 1,000 at a time; fixed December 4, when Family passed 1,375). Until it is set up, the photo and affirmation slices show a friendly "nothing here yet" message.
- **Privacy (decided):** the repository is public, so the main folder's address is stored scrambled with a passphrase (AES-GCM, key from PBKDF2), in `shared/rewards-config.js`. **The birthday password (December 4):** until it has been typed in, the home screen opens with a card: "Prove it's your birthday. Type in the password to open your present." The right password shows "Happy birthday, Rahel!" with Geordie's birthday letter and a "Let's play" button, and the card never shows again. Capitals and spaces around the password do not matter. **The birthday letter (December 4)** is a Google Doc named "Birthday letter" in the main Drive folder, so it is never in this public code. The app reads it after the password, keeps a copy on the phone (so it opens offline too), and refreshes it whenever the Drive lists refresh. A "💌 Birthday letter" button on the home screen opens it any time after the password. The button only appears once the app has found the letter (it checks Drive each time the home screen opens), and until the Doc exists, the password card says "Your present is unlocked. Have fun!" instead. If it was somehow skipped, the wheel still asks for it the first time a photo is won. The API key is public but restricted to this site and to the Drive API.
- **Developer tools** (tap the version number in Settings five times): Refill lives, Test the wheel (with a menu to make the test spin land on a chosen category), Skip to the reward (shows the chosen category's reward without spinning), Scramble folder link, Check Drive.

**Setting up the rewards (for Geordie):**
1. In Google Drive, make a folder (for example "Rahel rewards"). Inside it, make folders named Family, Cats, Strange and Yucky, and two Google Sheets named Affirmations and Stories. Put a Google Doc named "Birthday letter" directly in the main folder (December 4).
2. Share the main folder: General access, "Anyone with the link", Viewer. Copy its link.
3. Make an API key: at console.cloud.google.com, create a project; in "APIs & Services", open Library and enable "Google Drive API"; in Credentials, choose "Create credentials", then "API key". Edit the key: under application restrictions choose "Websites" and add `https://mcruer.github.io/*`; under API restrictions choose "Restrict key" and tick "Google Drive API". Save.
4. In the game, open the developer tools, paste the folder link, choose a passphrase, and tap "Scramble folder link". Send Claude the scrambled text and the API key, to put in `shared/rewards-config.js`.
5. On Rahel's phone, enter the passphrase the first time the wheel asks for it ("Test the wheel" in the developer tools is a good way to do this).

### Shapes (decided and built, November 29)

- **Every 5th level is a shape** instead of a cube (decided by Geordie). The shapes alternate: levels 5, 15, 25 and so on are a **plus sign** (a centre block with an arm on each of its six sides), and levels 10, 20, 30 and so on are **stairs** (three steps two blocks deep, and four steps from level 60). More shapes can be added later in `SHAPES` in `cube/logic.js`.
- **Inside corners (Geordie's rule):** when an arrow's straight line reaches an inside corner, it climbs onto the next face and keeps going until it reaches an outside edge, where it flies off. Arrow bodies can also bend into inside corners. A card explains this the first time she meets a shape.
- Shapes are sized so they have about as many cells as the cube would have at that level.
- **Yellow arrows on shapes (decided):** yellow arrows start at level 21 on cubes and level 25 on shapes (level 25 always has one). On a shape, a yellow arrow's trip goes straight around, rolling over outside edges and climbing inside corners, until it is back where it started (16 to 48 cells, at most about twice a lap of the cube). Every trip was checked to come back heading the same way.
- The generator deliberately tries arrows whose lines climb inside corners, so the rule matters on every shape level. These arrows are usually among the last to leave.
- **Camera follows yellow arrows (decided, refined November 29 and 30):** the camera stays where it is when she taps a yellow arrow (she can already see it; it only turns first if the arrow's face is almost edge-on). The arrow slides at a steady pace and stops at an edge only when the next face would be nearly hidden (turned more than about 72 degrees away from her). It waits there while the shape turns (0.8 seconds), aiming between the next two faces so that the following edge usually needs no stop. Once it flies off, the shape turns back to where it was. A blocked yellow arrow is followed the same way to whatever stopped it and back again. If the arrow it bumps into is on a face she cannot see (for example just over the next edge), the shape turns to show both faces at once before the arrow slides back, and the blocker's red glow lasts long enough to be seen. Touching the screen hands control straight back, and the arrow finishes quickly.
- **Blocked yellow arrows (decided):** they stay yellow and get a red outline, so they still read as yellow arrows.
- **Arrowheads fold over edges:** an arrowhead is a strip that follows the arrow's route and narrows to a point, so it bends over edges and into inside corners like the body, instead of sticking out into the air.
- **Drawing:** every arrow is now a 3D ribbon on the surface (on cubes too), instead of being painted on face pictures. Arrows stay crisp at any zoom.
- **Later, maybe:** L and T shapes, long boxes, or a dodecahedron after the birthday.

### Option B: Match-3

- She swaps adjacent pieces to make lines of 3 or more, which then clear. Pieces fall, the board refills, and chain reactions cascade.
- Special pieces are created by matching 4, 5, or an L or T shape. Each level has a goal and a move limit.
- If no moves are possible, the board reshuffles automatically.
- **Do not use a candy theme, and avoid any naming or visuals that resemble Candy Crush.** King is aggressive about its trademarks.
- Most of the work is in the "juice": cascade timing, bounces, and effects.

## Feedback button (required)

Rahel needs an easy way to tell us what she doesn't like.

- A feedback control opens a small panel. **Decided:** it is always visible, as a speech-bubble button in the top bar of the game and on the home screen.
- **Voice input first:** a large microphone button uses Safari's speech recognition (`webkitSpeechRecognition`) to turn her speech into text, which she can review before sending. Whether this works in a home-screen web app on iOS is uncertain, so feature-detect it and handle errors.
- **Fallback:** if speech recognition is unavailable or fails, show a plain text box instead. The iPhone keyboard's own dictation key still works there.
- Every submission automatically includes the game, the level number, the current board state (serialized so it can be reloaded), the app version, and a timestamp.
- **Where the notes go:** submissions are posted silently to a **Google Form**, and responses collect in a **Google Sheet** that Geordie owns. The form's ID and field entry IDs go in `shared/feedback-config.js`. Geordie still needs to create the form (**TBD**), so build with placeholder IDs until then.
- While the IDs are placeholders, notes are saved on the phone. They are sent automatically once the real IDs are filled in and the app updates. Notes written while offline are also kept and sent later.
- **How to set up the form (for Geordie):**
  1. Create a Google Form with six "Paragraph" questions named Message, Game, Level, Board, Version and Time. Turn off "Collect email addresses" and any sign-in requirement.
  2. In the Responses tab, choose "Link to Sheets" to create the Google Sheet.
  3. Open the form's ⋮ menu, choose "Get pre-filled link", type a different word into each question (for example "m", "g", "l", "b", "v", "t"), and choose "Get link".
  4. Paste that link to Claude. The link contains the form ID (the long code after `/d/e/`) and one `entry.123456789` number per question, which go into `shared/feedback-config.js`.
- Add a hidden developer option to load a board from a pasted serialized state, so reported problems can be reproduced.

## Personalization

- The app's name is **TBD**. Geordie will choose it. Until then, the placeholder is "Rahel's Games". The name appears in `manifest.webmanifest` (`name` and `short_name`), in the `<title>` and `<h1>` of `index.html`, and in the `apple-mobile-web-app-title` tag of both `index.html` and `water/index.html`.
- Her name appears on the title screen.
- A hidden birthday message is **TBD**. One idea is to unlock it at level 4, for December 4. Keep in mind that the repo is public, so anything in the code can be read by anyone who looks.

## Play stats (decided December 3, built)

- Geordie wanted to know how much Rahel plays. Decided: she can see the numbers herself, and she is told that Geordie gets them.
- **On the phone:** a "Your stats" button on the home screen opens a card with time played (in all, and today), each game's level and time, levels finished and wheel spins. It says "Counted since (date), only while you are playing. Geordie gets a daily summary of these numbers ♥".
- **Time** only counts while a game is on screen and she has touched it in the last minute (`shared/stats.js`).
- **To Geordie:** each finished day is sent once, as one row, to a Google Form whose responses collect in a Google Sheet Geordie owns. The columns are Date, Water minutes, Cube minutes, Water level, Cube level, Water levels finished, Cube levels finished, Wheel spins and Version. A day is sent the first time the app is opened after it ends. Until the form is set up, days are kept on the phone (up to 120) and sent later.
- **How to set up the form (for Geordie):**
  1. Create a Google Form with nine "Short answer" questions named Date, Water minutes, Cube minutes, Water level, Cube level, Water levels finished, Cube levels finished, Wheel spins and Version. Turn off "Collect email addresses" and any sign-in requirement.
  2. In the Responses tab, choose "Link to Sheets".
  3. Open the form's ⋮ menu, choose "Get pre-filled link", type something different into each question (for example 1 to 9), and choose "Get link".
  4. Paste that link to Claude, who puts the form ID and the nine entry numbers into `shared/stats-config.js`.

## Not allowed

- No ads, coins, purchases, or third-party scripts. No analytics or tracking, except the play stats above, which Rahel can see and is told about (decided December 3).
- Do not copy art, names, sounds, or other assets from the original games. Make our own.
- Do not use any external network requests other than the feedback submission, (decided December 1) reading the reward wheel's content from Geordie's Google Drive, and (decided December 3) sending the daily play stats to Geordie's Google Form.

## Working conventions for Claude Code sessions

- Geordie is an experienced R developer but is not a JavaScript or web developer. Explain things in plain terms, and give him copy-paste-ready commands whenever he has to do anything himself.
- Geordie usually works from his iPhone. After each meaningful change, make sure it is deployed so he can test it on his phone, and tell him what to test.
- Keep this spec up to date. When a TBD is decided, replace it with the decision.
- Write commit messages that say what changed for the player, not just what changed in the code.

## Status

- **December 4, 2026 (evening):** the wheel always shows five equal slices with new names (Family, Weird, Cute, Rabbit Hole and Yucky), and the odds are set separately: 17.5%, 17.5%, 25% and 40%, with yucky taking an equal share from each group. Geordie's birthday letter shows after the password and from a home-screen button (version 0.8.4).
- **December 4, 2026 (later still):** the birthday password is asked for on the home screen. Affirmations are off the wheel, and yucky stuff only joins the wheel once she has seen everything else, then shrinks to a sliver after 3 landings (version 0.8.3).
- **December 4, 2026 (later):** Arrow Cube hints come back for free too, one every 2 hours up to 5 (version 0.8.2).
- **December 4, 2026:** Water Sort undos come back for free, one every 2 hours up to 5. Photo rewards preview backwards, then she swipes forwards through them all. Drive folders with more than 1,000 photos are read in full (version 0.8.1).
- **December 3, 2026 (very late):** Water Sort levels 1 to 3,000 come from a fixed list ordered by difficulty, in cycles of ten with a labelled Hard level every tenth level (every Water Sort level from 8 on changed). A "Your stats" card on the home screen, with a daily summary sent to Geordie once his form is set up (version 0.8.0).
- **December 3, 2026 (late night):** Arrow Cube gets Water Sort's rules: hints are one supply carried across levels (5 to start, one more for every 5th level finished, then one per spin), and Restart costs a spin instead of a life (version 0.7.4).
- **December 3, 2026 (night):** in Water Sort, each undo past the supply costs a spin, every 5th level finished earns an undo, and Restart costs a spin (version 0.7.3).
- **December 3, 2026 (evening):** Water Sort undos are one supply carried across levels instead of 5 per level (version 0.7.2).
- **December 3, 2026 (later):** 200 longer weird stories, each with its own rabbit-hole link (version 0.7.1).
- **December 3, 2026:** harder on purpose, so she reaches the wheel more often (version 0.7.0). Arrow Cube has 2 hearts, up to 3 wheel continues per level, 2 free hints per level with 3 more per spin, and tighter levels (every cube board changed). Water Sort has 5 undos to start, carried from level to level, with one more per spin, and the spare bottle costs a spin.

- **December 1, 2026 (later):** hearts, lives and the reward wheel in Arrow Cube, with built-in weird stories and Google Drive content (version 0.5.0).
- **December 2, 2026 (later):** photo rewards play a quick run of 15, then can be browsed and zoomed (version 0.6.0).
- **December 2, 2026:** family and strange photos come as a slideshow, stories wait by length, and yucky stuff is a round of freeing prisoners from the photos (version 0.5.8). The Water Sort difficulty discussion is parked in SPEC.md.
- **December 1, 2026 (late night):** a "Show difficulty" switch in Water Sort's developer tools puts each level's difficulty score on the end-of-level card (version 0.5.6).
- **December 1, 2026 (night):** a way to measure Water Sort difficulty (`tests/water-difficulty.mjs`), and a blind test of it for Geordie. No levels changed.
- **December 1, 2026 (evening):** the reward wheel is spun by swiping, and weird stories have a "Down the rabbit hole" button (version 0.5.4).
- **Version 0.4.4:** the home-screen icon and browser favicon use illustrated glass tubes on a teal background, matching the Water Sort cover. The maskable icon has extra padding for different device icon shapes.
- **Version 0.4.3:** Water Sort bottles now match the illustrated covers more closely, with rounder bases, open glass rims, brighter reflections, and curved liquid surfaces when upright.
- **Version 0.4.2:** original illustrated covers for Water Sort and Arrow Cube, with related teal and plum game backgrounds, refreshed controls and clearer glass reflections. Both covers are compressed WebP files cached for offline play. The cube cover was illustrated from a screenshot of level 21 to reflect the dense paths, edge crossings, and single-headed arrows used in play.
- **December 1, 2026:** big cube levels are much tighter (boards are tightened after building), and levels are built in the background so there is no pause (version 0.4.1). Every capped cube board changed.
- **November 30, 2026 (late):** cube levels come in cycles of ten with a labelled Hard level every tenth level; test levels 30, 40 and 50 for choosing the peak (version 0.4.0). Every cube board changed (cube `GEN_VERSION` 5).
- **November 30, 2026 (night):** when a yellow arrow bumps into an arrow on a face she cannot see, the camera turns to show it (version 0.3.6).
- **November 30, 2026 (evening):** the camera no longer moves as soon as a yellow arrow is tapped; it waits until the arrow reaches a face she cannot see (version 0.3.5).
- **November 30, 2026 (later):** arrowheads now fold over edges instead of sticking out (version 0.3.4).
- **November 30, 2026:** smoother camera for yellow arrows (stop at an edge while the shape turns), red outline for blocked yellow arrows, and testing tools: Clear all but yellow, Finish level, Easy levels (version 0.3.3).
- **November 29, 2026 (night):** cube levels are much harder: fewer giveaway arrows at the edges, deeper chains, more arrows wrapping over edges, fewer same-direction clusters, and no grid dots (version 0.3.2). Every cube board changed (cube `GEN_VERSION` 4).
- **November 29, 2026 (evening):** yellow arrows on shapes from level 25, the camera follows yellow arrows, and a fix for shapes starting off-centre after using the keyboard (version 0.3.1).
- **November 29, 2026 (later):** every 5th cube level is a plus sign or stairs, with the inside-corner rule (version 0.3.0).
- **November 29, 2026:** cube arrows are black by default with a "Colourful arrows" switch, and every cube starts showing the whole cube (version 0.2.3).
- **November 28, 2026 (night):** cube levels are now densely covered in arrows, with no big empty patches (version 0.2.2). Every cube board changed (cube `GEN_VERSION` 3).
- **November 28, 2026 (evening):** the arrow cube now grows to 20×20 faces by level 200 (version 0.2.1).
- **November 28, 2026 (later):** the arrow cube is playable (version 0.2.0), with yellow loop arrows, red arrows, hints, and saved progress.
- **November 28, 2026:** the first complete version of water sort is built: generated and verified levels, all three special mechanics, pour animation, sounds, colour symbols, undo, restart, the spare bottle, the feedback panel (with placeholder form IDs), offline support, and icons. The second game has a "Coming soon" card on the home screen.
