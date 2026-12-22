# Pool

A pool game for the browser, live at **https://8carlosf.github.io/pool/**: accurate physics, a drawn island to play on, computer opponents, and two players on one screen or online.

![A shot in British 8-ball](docs/play.jpg)

```sh
mise run dev     # install if needed, then start the development server
mise run build   # install if needed, then build the static site in dist/
mise run test    # physics, rules and opponent tests, and type checks
mise run relay   # the relay for online play, on this machine
```

The game can be installed from the browser's menu, and after the first visit it opens and plays without a connection. Only online play needs one.

## Playing

Drag to turn the aim (slowly for a fine turn), or tap where you want to aim. The left and right arrow keys turn it finely, and Shift makes them finer still. In the Above view, dragging turns the cue round the white. The right button moves the camera in every view, and so do two fingers in Above and Room. In the Player view, dragging up and down or scrolling raises and lowers your eye. The bar at the bottom, or the controls at both sides on a phone held sideways, sets the angle of the cue, where it hits the white, and the power. Space or Shoot plays the shot; pressing again speeds up the roll. V changes the view. The guide button goes from off to basic (where the white goes and what it meets) to full (a short line for what happens next).

The controls go back to neutral after every shot. A faint mark shows where that player had them last time.

A match is remembered before every shot, so it can be continued from the menu after closing the page.

Practice has demo shots: stop, follow, draw, half-ball, side, swerve, massé and jump. Same shot again puts the balls back with the controls as they were, ready to change.

## Online

The host picks the game and which guides and cameras both players may use, then sends a link. With only one of either allowed, its button is not shown. The host's browser runs the match and has the last word, so the host has to keep the page open. If either player drops out, the match waits: the guest opens the link again, and the host picks Continue last match.

`relay/` is a small Cloudflare Worker that passes messages between the two players. It knows nothing about pool, so it only has to be deployed again when `relay/` itself changes. `mise run relay-deploy` deploys it. Its address is `RELAY` in `src/net.ts`.

## Games

British 8-ball (Blackball), Pub two-shot, Classic 8-ball, 9-ball, Straight pool and Practice. The rules follow [Virtual Pool 4's rule pages](https://vponline.celeris.com/support/rules/id/6), with these differences:

- Only the 8 in Classic 8-ball has to be called.
- The computer never pushes out in 9-ball, but it does decide whether to accept yours.

British games and Practice use a seven-foot table with 2 inch balls and tight pockets. The others use a nine-foot table with 2 1/4 inch balls.

## Code

- `src/physics.ts` is the simulation: sliding, rolling, side, squirt, throw, jumps, swerve, cushions and pockets. It knows nothing about the page.
- `src/rules.ts` judges a finished shot and says what happens next.
- `src/ai.ts` picks shots for the computer by trying them on the real physics. It runs in a worker.
- `src/game.svelte.ts` runs a match: turns, controls, opponents and sounds.
- `src/net.ts` is the line to the other player of an online match, and the messages they exchange.
- `src/offline.js` is the service worker that keeps a copy of the game.
- `src/world` builds the table, the balls and the island out of roles such as `cloth` or `leafA`, never colours.
- `src/render/looks.ts` holds the palettes and styles, and `src/render/shaders.ts` paints them.

Settings has separate volumes for effects and background, a choice of sounds, and the art controls. Play demo runs a few shots with the current choices and then puts the match back. Copy settings puts everything on the clipboard. The backtick key opens it too.

## License

MIT, see [LICENSE](LICENSE).
