# Rehearsal

The stageshow hand-over for the launch video's stages (`src/scenes`).

**Starting point.** No gold example was copied. The product already has its
own illustration (the landing page's `HeroStage`, `Agents` band and
`LandingTerminal` transcripts), so per `references/looks.md` the stages use
the developer's own components: the same markup, with `marketing.css` and
`tokens.css` imported from the repo. Stageshow supplies the `Stage`, the
`Act` scripts, the cursor, the virtual clock for recording, and the framing
rules (corner bleed, satellites straddling the hero, whole words, crop only
filler).

**Gate.** `node scripts/film.mjs "http://localhost:5199/?scene=<name>" --select ".ss-fit, .ss-stage" --width 600 --gate`

| Scene | Result |
|---|---|
| workflow | passed |
| agent | passed |
| share | one line left, deliberate: `uneven gutters` on the pasted `.env` block, which sits in its message column as a chat draws it |
| teams | passed, after fixing a row that jumped as it opened, icon swaps and a half-pixel glyph |
| run | passed; terminal lines rise in with the landing page's own animation |
| dashboard | one line left, deliberate: `uneven gutters` on `.m-app-panel`, which is the app's own anatomy (the sidebar sits left of the inset content panel, as on klef.sh) |

**Fixed from the first run.** Stages unclipped; windows landing on a
transform (now translate and fade only, on their own layer); the new table
row popping in and pushing the rows below (now opens its height, text faint
until the edge passes); the ask field swapped for plain text on save (now
one box whose edge fades); a toast icon on a half pixel.

**Accepted.** Caret and typed-text steps (a terminal types a character at a
time); the dashboard terminal growing a line when output prints (`data-snap`).

**Not checked.** The compact (phone-column) designs: these stages are only
ever recorded at 600x400 for the video, never shown on a page.

**Transcripts.** Every CLI line is the CLI's own output (setup.ts, sync's
`Pushed ... (version ...)`, restore, ask, run), and the ask banner is
FilePane.tsx's wording, shortened to its first two sentences.
