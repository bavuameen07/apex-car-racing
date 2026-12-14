// Vector icons for the four power-ups (used by the HUD and the menus).
import { ITEMS } from '../../shared/items.js';

const SHAPES = {
  turbo: (
    <>
      <path d="M27 3 9 27h12l-4 18 22-27H26z" fill="currentColor" />
      <path d="M27 3 9 27h12l-4 18 22-27H26z" fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="1.5" strokeLinejoin="round" />
    </>
  ),
  rocket: (
    <>
      <path d="M24 3c7 6 10 16 8 27H16C14 19 17 9 24 3z" fill="currentColor" />
      <path d="M16 24 8 36l8-3zM32 24l8 12-8-3z" fill="currentColor" opacity="0.75" />
      <circle cx="24" cy="17" r="4" fill="rgba(0,0,0,0.45)" />
      <path d="M19 33l5 12 5-12z" fill="#ffd23f" />
    </>
  ),
  oil: (
    <>
      <path d="M24 4S9 22 9 31a15 15 0 0 0 30 0C39 22 24 4 24 4z" fill="currentColor" />
      <path d="M17 31a7 7 0 0 0 7 7" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  slime: (
    <>
      <path d="M6 30c0-9 6-13 9-20 2 4 5 5 9 5s6-3 9-7c3 8 9 12 9 22 0 8-8 13-18 13S6 38 6 30z" fill="currentColor" />
      <circle cx="18" cy="29" r="4" fill="rgba(255,255,255,0.7)" />
      <circle cx="30" cy="33" r="2.6" fill="rgba(255,255,255,0.55)" />
      <circle cx="27" cy="24" r="1.8" fill="rgba(255,255,255,0.5)" />
    </>
  ),
  ball: (
    <>
      <circle cx="24" cy="25" r="18" fill="currentColor" />
      <path d="M10 18a18 18 0 0 1 14-11" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M6 25h36M24 7v36" stroke="rgba(0,0,0,0.3)" strokeWidth="2.5" />
      <circle cx="24" cy="25" r="3.2" fill="rgba(0,0,0,0.45)" />
    </>
  ),
  shield: (
    <>
      <path d="M24 3 41 9v13c0 11-7 18-17 23C14 40 7 33 7 22V9z" fill="currentColor" />
      <path d="M16 23l6 6 11-12" fill="none" stroke="rgba(0,0,0,0.5)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};

export function ItemIcon({ item, size = 48, style, className }) {
  const def = ITEMS[item];
  if (!def) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" style={{ color: def.color, ...style }} className={className} aria-label={def.name}>
      {SHAPES[item]}
    </svg>
  );
}
