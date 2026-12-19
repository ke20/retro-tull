# 🚤 Retro Tull

🇬🇧 **English** · 🇫🇷 [Français](README.fr.md)

A real-time web app to run a team retrospective online. People join with a link or a code. They do not need an account.

🌍 The app is in French and English. Each person picks their language with the FR / EN button. The host picks the language of the secret word.

## 🗺️ Steps

1. 🎲 **Ice breaker**. The host picks one game:
   - 🔤 **Word game**: everyone looks for the same secret word of 5 to 8 letters, in 7 tries. A podium shows the winners.
   - 🚗 **City chaos**: a multiplayer arena seen from above, in the style of 90s action games. The city is on an island, with a wooden boardwalk, beaches, a harbour and jet skis. Hurting passers-by, stealing cars or attacking the police brings the police after you. The player with the most knockouts wins.
2. ✍️ **Writing**: each person puts tickets on an infinite canvas. The canvas has zones that depend on a theme (Speed boat, Hot-air balloon or Rocket). Other people cannot read the tickets yet.
3. 🎡 **Presentation**: a wheel picks the next person, and their tickets turn face up. The host can group tickets into piles.
4. 📊 **Voting**: people vote with reactions. The ranking updates live.
5. 🎯 **Action plan**: the host writes the actions, with an owner and a due date.
6. 🎰 **Next host**: a random draw among the participants, except the current host.
7. 🏁 **End**: a zip export with a screenshot of each step, a summary `resume.md` and the data `retro.json`.

👑 The person who creates the game is the host. The host moves between steps, starts a timer that everyone sees, and can remove a participant. A participant who reloads the page comes back to the game.

## 🚀 Getting started

You need Node 24. The exact version is set in `mise.toml` for [mise](https://mise.jdx.dev).

```bash
mise install
mise run install   # npm dependencies
mise run start     # server on http://127.0.0.1:3000
mise run test      # unit tests
```

The server only listens on `127.0.0.1`. To let people join from other computers, put it behind a tunnel or a reverse proxy with HTTPS. ngrok domains are allowed by default. Add other domains to the `ALLOWED_HOSTS` variable (a comma-separated list).

Environment variables: `PORT` (3000 by default; the server takes the next port if this one is busy) and `ALLOWED_HOSTS`.

## 🔒 Security

- An allowlist on the `Host` header blocks DNS rebinding. The server also checks the `Origin` of the WebSocket.
- A strict schema (zod) checks every message, with maximum sizes and a rate limit for each connection.
- Each participant gets a random secret. The server checks every host action.
- The secret word and the hidden tickets stay on the server until they are revealed.
- helmet sets the security headers, with a CSP. The front-end libraries come from the server itself, not from a CDN.

## ⚠️ Limits

- The games live in one process, so only one server instance can run at a time. Games are saved in `data/` and deleted after 24 hours without activity.
- At most 20 games, 30 participants per game and 40 tickets per person.
- Only two languages: French and English.
- Vue compiles the templates in the browser, so the CSP needs `'unsafe-eval'`. The app never uses `v-html`.

## 🧱 Stack

Node, Express, Socket.IO and zod on the server. Vue 3 in the browser, with no build step.

```
server/   HTTP, WebSocket, game rules, validation, dictionary, export
shared/   code shared by the server and the browser (themes, arena map)
public/   interface (Vue 3), sounds
test/     unit tests (node --test)
```

## 🙏 Credits

The code draws all the graphics (Canvas 2D and SVG). The recorded sound effects are under the CC0 license, and `public/sfx/CREDITS.md` lists their sources. WebAudio creates the other sounds.
