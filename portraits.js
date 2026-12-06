// Victorian-style silhouette cameos for the four "history maker" personas.
// Original drawings: one shared profile bust, dressed differently for each persona.
(function () {
  const INK = '#1a120c', PAPER = '#e9dcc3', GOLD = '#c9a56a';
  const BUST = 'M62 232 C58 205 62 190 78 178 C74 166 70 156 66 146 C52 128 50 96 64 76 C78 54 110 50 126 62 C134 70 136 80 134 88 C138 94 144 100 146 106 C144 110 138 112 135 113 C137 116 138 119 135 121 C137 124 137 128 133 130 C134 136 132 142 124 146 C118 148 114 150 114 156 C114 166 118 172 128 178 C150 186 162 200 166 232 Z';
  const frame = inner => `
    <defs><clipPath id="cameoClip"><ellipse cx="100" cy="122" rx="76" ry="98"/></clipPath></defs>
    <ellipse cx="100" cy="122" rx="76" ry="98" fill="${PAPER}"/>
    <g clip-path="url(#cameoClip)">${inner}</g>
    <ellipse cx="100" cy="122" rx="76" ry="98" fill="none" stroke="${GOLD}" stroke-width="3"/>
    <ellipse cx="100" cy="122" rx="84" ry="106" fill="none" stroke="${GOLD}" stroke-width="1.5"/>
    ${Array.from({ length: 28 }, (_, i) => { const a = i / 28 * Math.PI * 2; return `<circle cx="${(100 + Math.cos(a) * 80).toFixed(1)}" cy="${(122 + Math.sin(a) * 102).toFixed(1)}" r="1.8" fill="${GOLD}"/>`; }).join('')}`;
  const bust = `<path d="${BUST}" fill="${INK}"/>`;
  const P = {
    // a street hawker of murder sheets: top hat, cravat, a sheet held up
    drama: frame(`${bust}
      <path d="M74 64 L78 16 L122 14 L124 62 Z" fill="${INK}"/>
      <ellipse cx="99" cy="64" rx="44" ry="7" transform="rotate(-6 99 64)" fill="${INK}"/>
      <rect x="77" y="50" width="46" height="6" fill="#6b1f0c"/>
      <path d="M116 176 L132 188 L120 198 Z" fill="#6b1f0c"/>
      <g transform="rotate(-10 158 150)"><rect x="140" y="122" width="40" height="54" fill="#f3ead8" stroke="${INK}" stroke-width="2"/>
        <rect x="146" y="130" width="28" height="6" fill="#8a1c0c"/><rect x="146" y="141" width="28" height="2.5" fill="${INK}"/>
        <rect x="146" y="147" width="22" height="2.5" fill="${INK}"/><rect x="146" y="153" width="26" height="2.5" fill="${INK}"/><rect x="146" y="159" width="18" height="2.5" fill="${INK}"/></g>
      <ellipse cx="146" cy="178" rx="9" ry="7" fill="${INK}"/>`),
    // a ballad singer: Scottish bonnet with a bobble and feather, a fiddle at the shoulder
    nostalgia: frame(`${bust}
      <ellipse cx="94" cy="62" rx="46" ry="13" transform="rotate(-9 94 62)" fill="${INK}"/>
      <path d="M58 70 Q96 52 136 66 L134 74 Q96 62 60 78 Z" fill="#7a4a1c"/>
      <circle cx="92" cy="46" r="7" fill="${INK}"/>
      <path d="M62 64 Q40 40 46 20 Q56 44 70 58 Z" fill="${INK}"/>
      <g transform="rotate(-38 150 200)"><ellipse cx="150" cy="212" rx="24" ry="16" fill="#5a3418"/><ellipse cx="150" cy="190" rx="18" ry="12" fill="#5a3418"/>
        <rect x="146" y="150" width="8" height="34" fill="#3a2010"/><circle cx="150" cy="148" r="6" fill="#3a2010"/></g>`),
    // a statesman: full curled wig and a chain of office
    minister: frame(`${bust}
      <path d="M58 132 C44 104 50 66 76 54 C96 44 120 48 128 62 C112 58 92 62 82 76 C74 92 76 118 82 140 Z" fill="#d8ccb6" stroke="${INK}" stroke-width="2"/>
      ${[[60, 92, 12], [56, 114, 13], [60, 136, 13], [68, 156, 12], [72, 74, 11], [86, 58, 10], [66, 176, 11]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#d8ccb6" stroke="${INK}" stroke-width="2"/>`).join('')}
      <path d="M84 196 Q114 218 150 200" fill="none" stroke="${GOLD}" stroke-width="5" stroke-dasharray="2 5" stroke-linecap="round"/>
      <circle cx="118" cy="214" r="9" fill="${GOLD}" stroke="#8a6a32" stroke-width="2"/>`),
    // an archivist: hair in a bun, spectacles, the key to the drawers
    collector: frame(`${bust}
      <path d="M60 104 C50 76 70 52 100 52 C116 52 126 58 128 66 C108 62 88 70 80 90 Z" fill="${INK}"/>
      <circle cx="62" cy="70" r="17" fill="${INK}"/>
      <circle cx="132" cy="94" r="8" fill="none" stroke="${GOLD}" stroke-width="2.5"/>
      <path d="M124 92 L96 88" stroke="${GOLD}" stroke-width="2"/>
      <path d="M92 170 Q110 196 132 182" fill="none" stroke="${GOLD}" stroke-width="2"/>
      <g fill="${GOLD}"><circle cx="112" cy="196" r="6"/><circle cx="112" cy="196" r="2.5" fill="${INK}"/><rect x="110" y="201" width="4" height="18"/><rect x="114" y="211" width="6" height="3"/><rect x="114" y="216" width="5" height="3"/></g>`),
    // nothing saved: an empty frame with ash drifting across it
    empty: frame(`<rect x="0" y="0" width="200" height="240" fill="#2a211b"/>
      ${Array.from({ length: 22 }, (_, i) => `<rect x="${(i * 37) % 190 + 5}" y="${(i * 53) % 220 + 10}" width="3" height="3" fill="#8c837b" opacity=".7"/>`).join('')}
      <text x="100" y="140" text-anchor="middle" font-family="Georgia, serif" font-size="64" fill="#5a4c40">?</text>`),
  };
  window.personaPortrait = k => `<svg class="cameo" viewBox="10 10 180 228" aria-hidden="true">${P[k] || P.empty}</svg>`;
})();
