import { useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useParams } from 'react-router-dom';
import { Showroom } from './ui/Showroom.jsx';
import { MainMenu } from './ui/MainMenu.jsx';
import { PlaySetup } from './ui/PlaySetup.jsx';
import { Garage } from './ui/Garage.jsx';
import { Tracks } from './ui/Tracks.jsx';
import { Settings } from './ui/Settings.jsx';
import { HowToPlay } from './ui/HowToPlay.jsx';
import { MultiplayerMenu } from './ui/MultiplayerMenu.jsx';
import { initMultiplayer } from './net/multiplayer.js';
import { input } from './input/Input.js';
import { audio } from './audio/AudioEngine.js';
import { Loading } from './ui/Loading.jsx';
import { measureRefreshRate } from './ui/device.js';

const SinglePlayerRace = lazy(() => import('./ui/SinglePlayerRace.jsx'));
const MultiplayerRoom = lazy(() => import('./ui/MultiplayerRoom.jsx'));

// Bare studio shot of one car. scripts/make-thumbs.mjs photographs this page
// to produce the pictures on the menu cards.
function CarShot() {
  const { carId } = useParams();
  // three-quarter front view, lit brighter than the moody menu showroom
  return <Showroom carId={carId} spin={0} yaw={0.12} camera={[4.4, 1.7, 5.2]} style={{ position: 'fixed', inset: 0 }} background="#10131c" fill={1.3} exposure={1.4} />;
}

export default function App() {
  useEffect(() => {
    input.attach();
    initMultiplayer();
    measureRefreshRate(); // for frame pacing in races
    const offMute = input.on('KeyM', () => audio.toggleMute());
    return () => {
      offMute();
      input.detach();
    };
  }, []);

  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<MainMenu />} />
        <Route path="/play" element={<PlaySetup />} />
        <Route path="/race" element={<SinglePlayerRace />} />
        <Route path="/garage" element={<Garage />} />
        <Route path="/tracks" element={<Tracks />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/how-to-play" element={<HowToPlay />} />
        <Route path="/multiplayer" element={<MultiplayerMenu />} />
        <Route path="/multiplayer/:code" element={<MultiplayerRoom />} />
        <Route path="/thumb/:carId" element={<CarShot />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
