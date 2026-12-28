# Klef ask video

15 seconds, 1080x1080, 60 fps, with sound. One idea: your agent needs a key,
you type it in your browser, and it never goes through the chat. `src/Ask.tsx`
draws all of it, and `npm run render:ask` writes `out/klef-ask.mp4`.

It is cut to the music. Scene starts are counted in beats (114.75 BPM) in the
`S` table, and the track's drop lands on the logo. Each scene holds one big
thing, and the ground flips between light, dark and ember.

| Beats | On screen | Picture |
|---|---|---|
| 0 to 2 | Your agent needs a key. | The word "key." becomes a dark tile the camera dives into |
| 2 to 4 | I need a key to test this | Cmd V, and a fake key lands in the chat box |
| 4 to 6 | Don't paste it. | A wall of that key racing past, then sucked into a point |
| 6 to 9 | klef. Your agent asks. You type the key. | The drop: ember, the mark weaves in, the name slides out |
| 9 to 12 | It asks. | `klef ask STRIPE_SECRET_KEY` types itself |
| 12 to 18 | You type it. / Encrypted. | The page it opens: typed, saved, ciphertext, a lock snaps shut |
| 18 to 22 | Never in the chat. | The wall again, swept into `[klef:redacted]`; 15 tests passed |
| 22 to 29 | Free and open source. | `npx @klefsh/cli setup`, klef.sh |

`scripts/sfx.py` makes every sound effect from scratch, tuned to the track's
key, so nothing is licensed. It needs numpy and scipy; the results are in
`public/audio/ask/`.

The only key shown says it isn't real. The video never says agents leak
secrets on their own, or that no other tool redacts output.
