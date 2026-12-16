/**
 * Photorealistic Day & Night sky backdrop for the landing hero.
 *
 * Two jobs:
 *   1. The razor-sharp photographic sky UNDER the transparent WebGL aircraft
 *      canvas in HeroFlight — paints immediately with real clouds, sun rays
 *      (Day) and starry Milky Way + detailed full moon (Night), crossfading
 *      smoothly over 2 s whenever the `dark` class on <html> toggles.
 *   2. The complete fallback when WebGL is unavailable (or the context is
 *      lost): a real photographic sky with subtle star twinkle.
 *
 * Server-rendered markup only — zero client JavaScript.
 */
export function HeroFallbackSky() {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden="true"
    >
      {/* Gradient base fill behind photographic skies (first-byte color) */}
      <div className="hero-fallback-sky" />

      {/* Photorealistic Day sky (deep blue, radiant sun rays, sculptural cumulus clouds) */}
      <div
        className="hero-sky-backdrop hero-sky-backdrop--day"
        style={{ backgroundImage: 'url("/sky/day-sky.webp")' }}
      />

      {/* Photorealistic Night sky (Milky Way, crisp stars, detailed glowing full moon & clouds) */}
      <div
        className="hero-sky-backdrop hero-sky-backdrop--night"
        style={{ backgroundImage: 'url("/sky/night-sky.webp")' }}
      />

      {/* Subtle twinkling star shimmer overlay for Dark Mode */}
      <div className="hero-stars hero-stars--bright">
        <div className="hero-stars__field hero-stars__field--bright" />
      </div>
      <div className="hero-stars hero-stars--faint">
        <div className="hero-stars__field hero-stars__field--faint" />
      </div>
    </div>
  );
}
