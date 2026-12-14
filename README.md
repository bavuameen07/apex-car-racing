# Apex Velocity

3D multiplayer arcade racing in the browser: private rooms, seven tracks, seven cars,
power-ups, drift boosts and jumps. Plays on computers and phones.

The game lives in [`racing/`](racing/). Setup, controls and how to play with friends are in
[racing/README.md](racing/README.md).

## Run it on your computer

```bash
cd racing
npm install
npm run build
npm start        # then open http://localhost:3001
```

## Put it on the internet (Render)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/bavuameen07/apex-car-racing)

1. Click the button above (or in Render: **New → Blueprint** and choose this repository).
2. Sign in to Render with GitHub and allow it to read this repository.
3. Render reads `render.yaml`, shows one service called `apex-velocity`. Press **Apply**.
4. Wait for the first build (a few minutes). The service page then shows the game's address,
   something like `https://apex-velocity.onrender.com`. Open it, go to **Multiplayer**,
   create a room and send friends the invitation link.

Every later `git push` to `main` redeploys automatically. No settings or keys are needed.
On the free plan the service sleeps when nobody is using it, so the first visit after a pause
takes up to a minute. The region is set in `render.yaml` (Singapore); change it there
**before** the first deploy if your players are elsewhere.

The **CI** check on each push builds and starts the game on Linux with the same commands
Render uses, and runs the automated tests.
