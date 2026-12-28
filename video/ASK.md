# Klef ask video

25.5 seconds, 1080x1080, 60 fps, with sound. One idea: your agent needs a key,
you type it in your browser, and it never goes through the chat. `src/Ask.tsx`
draws all of it (no recorded clips), with every beat in its `T` table.
`npm run render:ask` writes `out/klef-ask.mp4`.

| Time | Headline | Picture |
|---|---|---|
| 0 to 2.4 s | Your agent needs a *key.* | A session stops on STRIPE_SECRET_KEY |
| 2.4 to 5.1 s | Don't paste it *in the chat.* | Cmd V drops a fake key in the chat box; it turns red and is struck out |
| 5.1 to 8 s | klef. Your agent asks. You type the key. | Ember floods out of the key, the mark weaves in, then drains into the command |
| 8 to 10.7 s | Now it asks *with Klef.* | `klef ask STRIPE_SECRET_KEY`, waiting |
| 10.7 to 14.5 s | You type it in *your browser.* | The page `klef ask` opens: value typed, Save value |
| 14.5 to 16.1 s | Encrypted *before it leaves.* | The dots turn into ciphertext, Saved |
| 16.1 to 21 s | Your agent *carries on.* / The key never touched *the chat.* | `klef run -- npm test`, `[klef:redacted]`, tests pass |
| 21 to 25.5 s | Free and open source, for you and your team. | `npx @klefsh/cli setup`, klef.sh |

The session shortens some CLI lines to fit. The only key shown says it isn't
real. The video never says agents leak secrets on their own, or that no other
tool redacts output. The music's beat drops as Klef's name appears.
