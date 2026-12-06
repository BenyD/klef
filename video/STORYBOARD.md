# Klef launch video

30 seconds, 1080x1080 (1:1), 30 fps, light, with sound, for the X launch post (see
`docs/launch-playbook.md`). No title card: it opens on the claim.

The product shots are stageshow scenes (`stages/`) built from the landing
page's own markup and CSS (`src/web/styles/marketing.css` and `tokens.css`,
imported from the repo), so the dashboard is the page's illustration, played.
`scripts/record.mjs` records each 600x400 stage at 1.8x on the kit's virtual
clock into `public/clips/` (1080x720, transparent). Remotion (`src/`) puts the
marketing page's eyebrow and headline above each clip and plays the scenes
back to back on one ground: each blurs up and out, quickly, before the next
rises in. Every string is the product's own; no value is ever shown.

| Time | Headline | Product shot |
|---|---|---|
| 0 to 4.6 s | Sharing .env files still means *Slack DMs* and emails. / Plaintext secrets, *everywhere.* | `share`: a team chat where a .env is pasted in plain text, its values then flagged red |
| 4.6 to 7.6 s | Introducing Klef. End-to-end encrypted *.env files.* | the same values turning into ciphertext |
| 7.6 to 13.8 s | Share with your team in one *invite.* / Each person opens only *what they need.* | `teams`: the Members dialog (TeamMembersDialog.tsx): invite as Developer, Copy link |
| 13.8 to 19.3 s | One command per *repo.* / One per new *machine.* | `workflow`: setup, then a new laptop runs `klef restore` |
| 19.3 to 23.5 s | Agents use your keys. They never see the *values.* | `run`: Claude Code runs `klef run -- npm test`, output redacted |
| 23.5 to 30 s | end card | Strand + klef, Your .env files, shared and synced., `npx @klefsh/cli setup`, footer: Free to start. Open-source CLI. · Visit klef.sh |

Klef's main job is sharing secrets across machines and teams, so the problem
is how `.env` files get shared today. Agents are one feature; the video never
claims they read or leak secrets on their own.

Sound (`public/audio`, generated with CoDesign: MiniMax Music v2 and
ElevenLabs Sound Effects v2): a music bed whose beat drops as the first feature
opens, plus whooshes on cuts, typing, clicks and chimes placed on
the frames each stage reported while it was recorded
(`public/clips/*.cues.json`, see `src/Sound.tsx`). Mix: soft, -26 LUFS integrated,
-13.7 dBFS peak.

To rebuild: `npm run dev` in `stages/` (port 5199), then
`node scripts/record.mjs <scene> <seconds>` for each scene, then
`npm run render`.
