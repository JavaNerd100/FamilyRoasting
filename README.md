# Who In Our Family?

Browser-based online multiplayer family voting game with funny questions, live reactions, party sounds, and animated result reveals.

## Features

- Room code + share link (easy to send on WhatsApp)
- Real-time sync over WebSockets
- No login required
- Secret voting and live vote status
- Modes:
  - Classic Voting
  - Rapid Fire (5 questions + countdown)
  - Custom Questions
- Each player enters their own name before join/create (no hardcoded names)
- Live emoji reactions (`😂 🤣 🔥 👀 🤭 😱`)
- Sound effects:
  - Vote click
  - Drum roll
  - Laughter reveal
  - Celebration winner
  - Meme SFX (boing / oops / wow / savage)
  - Optional background party music
- Mute/Unmute + Music toggle
- Mobile + desktop responsive UI
- Auto reconnect after network drops

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

## Deploy (Fastest: Render)

This app uses WebSockets, so use a Node host (not static-only hosting).

### 1. Push code to GitHub

```bash
git init
git add .
git commit -m "Who In Our Family game"
git branch -M main
git remote add origin <your-github-repo-url>
git push -u origin main
```

### 2. Deploy on Render

1. Go to [Render](https://render.com) and sign in.
2. Click `New +` -> `Blueprint`.
3. Connect your GitHub repo.
4. Render will detect [render.yaml](/Users/gouravthakur/Developer/familyRoastGame/render.yaml).
5. Click `Apply` to deploy.
6. After deploy, open your Render URL and share it on WhatsApp.

`PORT` is automatically provided by Render.

## Project Structure

- `/Users/gouravthakur/Developer/familyRoastGame/server.js` - Express + WebSocket game server
- `/Users/gouravthakur/Developer/familyRoastGame/public/index.html` - UI layout
- `/Users/gouravthakur/Developer/familyRoastGame/public/styles.css` - Party UI styles
- `/Users/gouravthakur/Developer/familyRoastGame/public/app.js` - Client game logic, realtime sync, sounds, confetti
