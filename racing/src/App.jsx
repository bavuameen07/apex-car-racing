import { useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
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

const SinglePlayerRace = lazy(() => import('./ui/SinglePlayerRace.jsx'));
const MultiplayerRoom = lazy(() => import('./ui/MultiplayerRoom.jsx'));

export default function App() {
  useEffect(() => {
    input.attach();
    initMultiplayer();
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
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
