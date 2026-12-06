// Woodcut-style silhouettes, one per kind of broadside, shown beside the sheet in the detail panel.
// Original drawings (simple SVG shapes), keyed by the keyword on each card.
(function () {
  const S = {
    dagger: '<path d="M50 4 L57 58 L43 58 Z"/><rect x="30" y="58" width="40" height="7" rx="2"/><rect x="45" y="65" width="10" height="20" rx="2"/><circle cx="50" cy="90" r="6"/>',
    gallows: '<rect x="8" y="88" width="84" height="7"/><rect x="20" y="8" width="8" height="82"/><rect x="20" y="8" width="58" height="8"/><path d="M28 30 L46 16 L50 16 L28 36 Z"/><rect x="69" y="16" width="2.5" height="30"/><circle cx="70.2" cy="52" r="6" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="44" y="70" width="44" height="5"/><rect x="48" y="75" width="4" height="14"/><rect x="80" y="75" width="4" height="14"/>',
    pistol: '<rect x="18" y="34" width="62" height="11" rx="2"/><rect x="76" y="30" width="5" height="6"/><path d="M18 34 L34 34 L30 82 Q28 88 20 86 L12 84 Q8 82 10 76 Z"/><path d="M34 45 Q40 58 34 60 L30 58" fill="none" stroke="currentColor" stroke-width="3"/>',
    torch: '<path d="M44 52 L56 52 L52 96 L48 96 Z"/><rect x="40" y="46" width="20" height="8" rx="2"/><path d="M50 44 C34 44 30 30 38 20 C40 28 44 28 45 25 C43 15 48 8 54 2 C55 12 62 16 62 26 C64 22 64 20 63 17 C70 26 68 42 50 44 Z"/>',
    ship: '<path d="M8 66 L92 66 L80 84 L20 84 Z"/><rect x="48" y="12" width="3.5" height="54"/><path d="M53 16 Q78 34 82 60 L53 60 Z"/><path d="M46 20 Q30 38 22 60 L46 60 Z"/><path d="M51 6 L64 10 L51 14 Z"/><path d="M2 92 Q12 86 22 92 T42 92 T62 92 T82 92 T100 92 L100 98 L2 98 Z"/>',
    flames: '<path d="M50 94 C24 94 16 70 28 50 C30 60 36 63 38 58 C33 42 44 24 57 6 C57 26 71 34 73 52 C77 46 77 42 75 36 C88 52 88 80 70 90 C64 93 57 94 50 94 Z"/>',
    moon: '<path fill-rule="evenodd" d="M50 12 A38 38 0 1 0 50 88 A38 38 0 1 0 50 12 Z M62 8 A32 32 0 1 1 62 72 A32 32 0 1 1 62 8 Z"/><path d="M70 28 l2.5 7 7 2.5 -7 2.5 -2.5 7 -2.5 -7 -7 -2.5 7 -2.5Z"/><path d="M82 54 l1.8 5 5 1.8 -5 1.8 -1.8 5 -1.8 -5 -5 -1.8 5 -1.8Z"/>',
    crown: '<path d="M14 74 L8 28 L32 48 L50 16 L68 48 L92 28 L86 74 Z"/><rect x="14" y="78" width="72" height="10" rx="2"/><circle cx="8" cy="26" r="5"/><circle cx="50" cy="14" r="5"/><circle cx="92" cy="26" r="5"/>',
    swords: '<g transform="translate(50 50) scale(.92) rotate(40) translate(-50 -50)"><path d="M50 3 L54.5 13 L54.5 70 L45.5 70 L45.5 13 Z"/><rect x="35" y="70" width="30" height="6" rx="3"/><rect x="47" y="76" width="6" height="14" rx="2"/><circle cx="50" cy="93.5" r="4.5"/></g><g transform="translate(50 50) scale(.92) rotate(-40) translate(-50 -50)"><path d="M50 3 L54.5 13 L54.5 70 L45.5 70 L45.5 13 Z"/><rect x="35" y="70" width="30" height="6" rx="3"/><rect x="47" y="76" width="6" height="14" rx="2"/><circle cx="50" cy="93.5" r="4.5"/></g>',
    scroll: '<rect x="24" y="16" width="52" height="68"/><circle cx="24" cy="16" r="8"/><circle cx="76" cy="16" r="8"/><circle cx="24" cy="84" r="8"/><circle cx="76" cy="84" r="8"/><rect x="34" y="30" width="32" height="3" fill="#14100d"/><rect x="34" y="40" width="32" height="3" fill="#14100d"/><rect x="34" y="50" width="24" height="3" fill="#14100d"/><circle cx="62" cy="68" r="7" fill="#14100d"/>',
    notes: '<ellipse cx="30" cy="78" rx="13" ry="9.5" transform="rotate(-22 30 78)"/><ellipse cx="72" cy="68" rx="13" ry="9.5" transform="rotate(-22 72 68)"/><rect x="38" y="20" width="5.5" height="58"/><rect x="80" y="10" width="5.5" height="58"/><path d="M38 20 L85.5 10 L85.5 22 L38 32 Z"/><path d="M38 34 L85.5 24 L85.5 32 L38 42 Z"/>',
    heart: '<path d="M50 88 C20 64 8 46 20 30 C31 17 46 21 50 34 C54 21 69 17 80 30 C92 46 80 64 50 88 Z"/>',
    tankard: '<rect x="22" y="26" width="42" height="64" rx="4"/><path d="M64 38 C86 38 86 74 64 74 L64 66 C76 66 76 46 64 46 Z"/><circle cx="28" cy="24" r="8"/><circle cx="40" cy="20" r="9"/><circle cx="53" cy="22" r="8"/><circle cx="62" cy="26" r="6"/>',
    church: '<path fill-rule="evenodd" d="M24 52 L50 30 L76 52 L76 94 L24 94 Z M44 94 L44 76 Q50 68 56 76 L56 94 Z"/><rect x="43" y="18" width="14" height="22"/><path d="M41 20 L50 4 L59 20 Z"/><rect x="48.5" y="-2" width="3" height="10"/><rect x="45" y="1" width="10" height="3"/>',
    coffin: '<path fill-rule="evenodd" d="M38 6 L62 6 L74 28 L62 94 L38 94 L26 28 Z M47 26 L53 26 L53 36 L61 36 L61 42 L53 42 L53 62 L47 62 L47 42 L39 42 L39 36 L47 36 Z"/>',
    hammer: '<g transform="rotate(-35 50 50)"><rect x="46" y="28" width="8" height="66" rx="2"/><rect x="26" y="12" width="48" height="18" rx="3"/></g>',
    bell: '<path d="M50 14 C30 14 26 36 26 56 C26 66 20 72 16 76 L84 76 C80 72 74 66 74 56 C74 36 70 14 50 14 Z"/><circle cx="50" cy="84" r="7"/><rect x="45" y="2" width="10" height="14" rx="3"/>',
  };
  const BY_KEYWORD = {
    MURDER: 'dagger', CRIME: 'dagger', EXECUTION: 'gallows', TRIAL: 'gallows', ROBBERY: 'pistol', RIOT: 'torch',
    SHIPWRECK: 'ship', EMIGRATION: 'ship', FIRE: 'flames', ACCIDENT: 'flames', DISASTER: 'flames', WONDER: 'moon',
    ROYALTY: 'crown', WAR: 'swords', ELECTION: 'scroll', POLITICS: 'scroll', SONG: 'notes', LOVE: 'heart',
    DRINK: 'tankard', RELIGION: 'church', DEATH: 'coffin', WORK: 'hammer', NEWS: 'bell',
  };
  window.silhouetteFor = function (keyword) {
    const k = BY_KEYWORD[keyword] || 'bell';
    return `<svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">${S[k]}</svg>`;
  };
  window.SILHOUETTES = S;
  window.silhouetteName = k => BY_KEYWORD[k] || 'bell';
})();
