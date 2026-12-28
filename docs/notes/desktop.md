# The desktop app (`desktop.sh`, `src/desktop.blood`)

`./desktop.sh APP OUT` copies a downloaded "T3 Code (Nightly).app" (the same version as this server) and puts `build/t3b-app` into it. `T3B=none` keeps the original's server, to compare with. `T3B=DIR` takes another build.

## What the script changes
- **The server.** `main.cjs` started `process.execPath … bin.mjs --bootstrap-fd 3`; it starts `Contents/Resources/t3b/t3b --bootstrap-fd 3` directly. A shim in `bin.mjs` could not do it: Node marks the pipes it inherits close-on-exec. `bin.mjs` is a shim all the same, for the app's `t3` command, which needs no pipes.
- **Apart from the real app.** Name "Transfusion" and id `dev.transfusion.desktop` (app and helpers), data in `~/.t3-blood`, browser profile `t3code-bl` (which also holds the single-instance lock). Port 3773 is only the first one tried.
- **Harmless.** No link types or document types in Info.plist, and `setAsDefaultProtocolClient` is out (Electron would take `t3code://` even without them). `app-update.yml` is gone, so there is no update feed. The `t3` link into `~/.local/bin` at the first start is out. Usage data is off through `LSEnvironment`, which counts only when macOS launches the app, not when its program is run from a shell.
- Every change in `app.asar` is as long as what it replaces, so nothing moves; the file's hashes and the one in Info.plist are written anew (the fuse that checks them is off in this release). A text that is not found exactly once stops the script: that is what a new version of the app looks like.
- **Signature:** the download's is checked first; the copy's is ad hoc, and the download mark is removed because macOS refuses such an app with it. It comes without the four rights that need the developer's account. So no passkeys and no shared keychain group.

## The protocol
fd 3: one line of JSON (`cli_dev.blood`); its `desktop…Fd` fields name the others. All are lines of JSON.
- **Telemetry**, both ways: the app sends its processes, power state and shell environment; the server sends `serverReady`, how often it wants figures, and `setDiagnosticsDemand` while someone looks at the resource page. `shellEnvironment` sets PATH before agents are looked for.
- **Browser**, both ways: the app draws preview tabs and says `attached`, `detached`, `shown`, `loadFailed`; `cdp` carries DevTools messages for one tab. The page's session is `t3-preview-page`. The server sends `release`, `pointer`, `viewerSize`, `turn`.
- A tab the app draws is an ordinary tab in `browser.blood` with `desktop` set. The app owns size, zoom, name, sign-in prompts and file pickers (while no agent acts). If the app does not take a tab in time it runs in the server's own Chromium, and the agent is told.
- `Page.close` makes the app detach the tab, and that may forget it before the closer is done. `drop_tab` therefore still closes the preview record; else the app keeps the page for good.
- Closing the pipes or the app's end is the server's end.

## Checks
- `node harness/desktop.mjs LAB blood|orig APP [keep]`: the whole app from outside, 13 steps. Run `harness/desktop-quiet.py APP` on the copy first, so its windows do not take the focus.
- With `keep`, `preview-tools.mjs LAB SET`, `preview-stream.mjs LAB` and `preview-manager.mjs LAB` run against the app; with both copies up they compare. 225 of 234 tool answers were the same. Of the rest 2 are paths with the lab's name in them; 3 are pages that failed or were left a moment ago, where the original still names the page before; 4 come from the file picker: an agent's click on an upload button leaves the picker open for `upload` here, while the original loses it.

- `FINDER=1` in front opens it through macOS (`open`), as the Finder does, with Chromium's sandbox on and the internet there: 13 of 13 on 8189b54a. T3 Connect's sign-in page then comes first; the script skips it.

## Measured
Six runs each, alternating, one project with one finished turn, load average 6 to 13, medians:

| | t3b | original |
|---|---|---|
| start to a server that answers | 0.90 s | 1.60 s |
| start to the chat on screen | 1.5 s | 2.0 s |
| memory of the whole app at rest (footprint) | 413 MB | 614 MB |
| of that the server | 38 MB | 231 MB |

## Not done
- A phone or browser cannot ask the app to update itself (`requestDesktopUpdate`).
- "Reveal in Finder" runs `open -R` instead of asking the app.
- T3 Connect's sign-in comes back through `t3code://`, which belongs to the real app.
- The log says `desktop backend recovery failed … record backend` at each start: the app only records servers that run its own program, to end one that outlived it. This server ends by itself when the app is gone.
- Never started with the user's real home, keychain and agents.
