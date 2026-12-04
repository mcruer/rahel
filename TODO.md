# To-do list

This is the running list of what is left before Rahel's birthday on **December 4, 2026**. `SPEC.md` holds the decisions themselves. Claude Code sessions should tick items off here and add new ones as they come up.

## Waiting on Geordie

- [ ] **Choose the app's name.** "Rahel's Games" is a placeholder. `SPEC.md` (under Personalization) lists every place the name appears.
- [ ] **Create the Google Form for the daily play stats.** `SPEC.md` (under Play stats) has a four-step recipe with the nine questions. Paste the pre-filled link to Claude. Until then, days are kept on the phone and sent later.
- [ ] **Create the Google Form for feedback notes.** `SPEC.md` (under Feedback button) has a four-step recipe. Paste the form's pre-filled link to Claude, and Claude will connect it. Until then, notes are saved on the phone and sent later.
- [ ] **Decide on the hidden birthday message:** what it says and how it unlocks (one idea is reaching level 4, for December 4). The repo is public, so anyone who looks at the code can read it.
- [ ] **Decide whether water sort needs coins or a shuffle.** The current default is no coins and no shuffle.
- [x] Send screenshots of Rahel's cube game (done: bendy arrows on the faces).
- [x] Decide on a limit for red arrows in the cube game (December 1: replaced by hearts, lives and the reward wheel).

- [x] Google API key made and added to the game (December 1).
- [x] Reward folder made and its scrambled address added to the game (December 1).
- [ ] Optional: put a link to read more in column C of the Stories sheet, for any stories you add there. Without one, the rabbit-hole button searches the web for the title.
- [x] Merge the longer weird stories from the other session (December 3: 200 stories, version 0.7.1).
- [ ] **Add a prisoner photo** for the yucky round: put a photo in the main rewards folder (not in a subfolder) and name it starting with "Prisoner", for example "Prisoner.jpg". Until then, a placeholder face is used.
- [ ] **Fill the reward folders:** family photos, cat photos, strange AI-ified photos, yucky bathroom photos (your own, AI-made or freely licensed, not random internet photos), affirmations, and any extra weird stories.
- [x] The birthday letter: the Google Doc "Birthday letter" is in the main rewards folder (Claude made it on December 4 from the letter Geordie sent). To change it, edit the Doc. The app shows it after the password and from the "💌 Birthday letter" button on the home screen. Edits to the Doc reach her phone within about six hours, or the next time she opens the letter.
- [ ] The birthday password: the home screen asks Rahel for it the first time she opens the app (December 4). Tell her the password, or let her guess. If you already entered it on her phone, the card will not show.
- [ ] Write affirmations, then ask Claude to put the slice back on the wheel.

## Test on a real iPhone

- [ ] The reward wheel: sounds (womp-womp on yucky), the countdown on Continue, and that Drive photos load once set up.
- [ ] The yucky round on the iPhone: photos flick smoothly, taps on prisoners feel fair, and the timings feel right (0.35 to 0.7 seconds per photo, prisoners from 0.45 seconds growing to 1.5).
- [ ] The photo viewer on the iPhone (reworked December 4): the backwards preview (0.6 seconds a photo) feels right, swiping forwards through all 15 is fine and not a chore, the full-screen buttons are easy to read, and pinching and double-tapping feel natural.
- [ ] A free Water Sort undo and a free cube hint come back after 2 hours with the app closed.
- [ ] Swiping the wheel feels right: gentle swipes ask for a bigger one, and hard swipes spin longer (December 1).
- [ ] "Down the rabbit hole" on a weird story opens Safari over the app, and closing it returns to the game.
- [ ] Lives: check that a life comes back after 30 minutes with the app closed.

- [ ] Sound plays (with the ring/silent switch off).
- [ ] Vibration works (it needs iOS 18 or newer).
- [ ] The microphone in the feedback panel works when the app is opened from its home-screen icon. If it does not, the panel should say so and fall back to typing.
- [ ] Nothing sits under the notch or the home bar, on both the home screen and the game.
- [ ] An update reaches the installed app: after a new version is deployed, close the app fully, open it, and check the version number in Settings.

## Building

- [x] Water sort: the complete first version (November 28).
- [x] Second game chosen: the 3D arrow cube (November 28).
- [x] 3D arrow cube: first playable version, with yellow loop arrows (November 28).
- [x] 3D arrow cube: grow to 20×20 faces by level 200 (November 28).
- [ ] 3D arrow cube: check on the iPhone that dragging, pinching and tapping feel right, and that big cubes (level 100 and up, and especially level 200) stay smooth.
- [x] Blocky shapes: every 5th cube level is a plus sign or stairs, with the inside-corner rule (November 29).
- [ ] Check on the iPhone that shapes now start centred after using "Go to level" (the fix for this is a best guess: the screen was measured while the keyboard was open).
- [ ] Watch a few yellow arrows with the camera following them (levels 25, 30 and 35 have them on shapes), and judge the speed.
- [x] Water Sort blind test: all three pairs matched the difficulty score (December 1).
- [x] Order Water Sort levels by difficulty, in cycles of ten with Hard levels (December 3).
- [ ] Play a few Water Sort cycles (for example levels 21 to 40 and 91 to 110) and say whether the Hard levels and the breathers feel right. Tune the mystery bump (30%) by feel.
- [ ] Later: choose new Water Sort mechanics. Everything discussed is in SPEC.md, under "Parked: ordering levels and new mechanics". New mechanics can be added to levels she has not reached yet.
- [x] Choose the hard-level peak (December 3: 2 free arrows from level 50, tighter everywhere).
- [ ] **Dial in the wheel friction (December 3):** play a few cube and Water Sort levels and say whether the wheel comes up too often or not often enough. The dials are cube hearts (2), wheel continues per level (3), cube hints (5 to start, carried across levels, one more for every 5th level finished, one per spin), cube Restart costing a spin, Water Sort undos (5 to start, carried across levels, one more for every 5th level finished, one per spin), Restart costing a spin, the spare bottle costing a spin, and the cube's free-arrow caps.
- [x] Build cube levels in the background, so there is no pause (December 1).
- [ ] Big cube levels (about 100 and up): hard levels are much tighter now (level 210: about 4 free while playing) but still have 7 to 15 free at the start. The next step would be re-routing the long "keystone" arrows.
- [ ] Try the shape levels on the iPhone (use "Go to level" for levels 5, 10, 15 and 105), and decide whether to add more shapes.
- [ ] Hidden birthday message, once its wording is decided.

## Before December 4

- [ ] Bump the version in `sw.js` and `shared/version.js`, then run `node tests/check.mjs`.
- [ ] Check that the cube's arrow colours are easy to tell apart, and consider a colour-blind option for them.
- [ ] Install fresh on Rahel's phone (Safari → Share → Add to Home Screen), and play a few levels of each game.
- [ ] After launch, avoid changing the water sort level generator, because that changes every level.

## Ideas (not decided)

- A hint button for water sort that shows one good move.
- A level picker for replaying old levels.
