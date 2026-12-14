// Post-processing stack, scaled by quality: SMAA, ambient occlusion (N8AO),
// bloom, a speed-driven radial motion blur, vignette and ACES tone mapping.
import { forwardRef, memo, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { EffectComposer, Bloom, Vignette, SMAA, N8AO, ToneMapping } from '@react-three/postprocessing';
import { Effect, ToneMappingMode, BlendFunction } from 'postprocessing';
import { Uniform } from 'three';

const speedBlurFrag = /* glsl */ `
  uniform float strength;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec2 dir = uv - vec2(0.5);
    float d = length(dir);
    float amt = strength * smoothstep(0.18, 0.75, d);
    if (amt < 0.001) { outputColor = inputColor; return; }
    vec4 acc = inputColor;
    const int N = 8;
    for (int i = 1; i < N; i++) {
      float t = float(i) / float(N);
      acc += texture2D(inputBuffer, uv - dir * amt * t * 0.09);
    }
    outputColor = acc / float(N);
  }
`;

class SpeedBlurEffect extends Effect {
  constructor() {
    super('SpeedBlurEffect', speedBlurFrag, { blendFunction: BlendFunction.NORMAL, uniforms: new Map([['strength', new Uniform(0)]]) });
  }
}

const SpeedBlur = forwardRef(function SpeedBlur({ session }, ref) {
  const effect = useMemo(() => new SpeedBlurEffect(), []);
  useFrame((_, dt) => {
    const r = session.local.render;
    const target = Math.max(0, (r.speed - 30) / 50) * 0.8 + (r.nitro ? 0.5 : 0);
    const u = effect.uniforms.get('strength');
    u.value += (target - u.value) * Math.min(1, dt * 4);
  });
  return <primitive ref={ref} object={effect} dispose={null} />;
});

// Memoised on the flags that change which effects exist. A re-render rebuilds
// the whole effect chain (and recompiles its shader, ~0.3 s on Windows), so a
// quality step that only changes the resolution must not cause one.
export const PostFX = memo(PostFXInner, (a, b) =>
  a.night === b.night && a.session === b.session &&
  a.quality.post === b.quality.post && a.quality.ao === b.quality.ao && a.quality.blur === b.quality.blur && a.quality.antialias === b.quality.antialias);

function PostFXInner({ quality, night, session }) {
  if (!quality.post) return null;
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {/* speed blur first: it samples inputBuffer, so it must run before other merged effects */}
      {quality.blur ? <SpeedBlur session={session} /> : <></>}
      {quality.ao ? <N8AO halfRes aoRadius={1.6} intensity={2.2} distanceFalloff={0.6} quality="performance" /> : <></>}
      <Bloom mipmapBlur luminanceThreshold={night ? 0.55 : 0.9} luminanceSmoothing={0.2} intensity={night ? 1.1 : 0.55} radius={0.7} />
      <Vignette offset={0.32} darkness={0.55} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      {quality.antialias ? <SMAA /> : <></>}
    </EffectComposer>
  );
}
