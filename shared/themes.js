// Retro themes. Shared by the server (zone validation) and the browser (rendering).
// Each theme has exactly four zones, laid out on a 2x2 board.
// Texts are { fr, en } (see localize() in shared/i18n.js); a local theme may use plain strings.

export const THEMES = {
  speedboat: {
    id: 'speedboat',
    name: { fr: 'Speed boat', en: 'Speed boat' },
    icon: '🚤',
    tagline: { fr: 'Où va notre bateau ?', en: 'Where is our boat going?' },
    zones: [
      { id: 'wind', icon: '🌬️', label: { fr: 'Vent', en: 'Wind' }, hint: { fr: 'Ce qui nous pousse en avant', en: 'What pushes us forward' } },
      { id: 'island', icon: '🏝️', label: { fr: 'Île', en: 'Island' }, hint: { fr: 'Nos objectifs, là où on veut aller', en: 'Our goals, where we want to go' } },
      { id: 'anchor', icon: '⚓', label: { fr: 'Ancres', en: 'Anchors' }, hint: { fr: 'Ce qui nous ralentit', en: 'What slows us down' } },
      { id: 'rocks', icon: '🪨', label: { fr: 'Rochers', en: 'Rocks' }, hint: { fr: 'Les risques à venir', en: 'The risks ahead' } },
    ],
  },
  balloon: {
    id: 'balloon',
    name: { fr: 'Montgolfière', en: 'Hot-air balloon' },
    icon: '🎈',
    tagline: { fr: 'Prenons de la hauteur', en: 'Let’s rise higher' },
    zones: [
      { id: 'hotair', icon: '🔥', label: { fr: 'Air chaud', en: 'Hot air' }, hint: { fr: 'Ce qui nous fait monter', en: 'What lifts us up' } },
      { id: 'sun', icon: '☀️', label: { fr: 'Destination', en: 'Destination' }, hint: { fr: 'Là où on veut arriver', en: 'Where we want to arrive' } },
      { id: 'sandbags', icon: '🎒', label: { fr: 'Sacs de sable', en: 'Sandbags' }, hint: { fr: 'Ce qui nous alourdit', en: 'What weighs us down' } },
      { id: 'storm', icon: '⛈️', label: { fr: 'Orage', en: 'Storm' }, hint: { fr: 'Les menaces à l’horizon', en: 'The threats on the horizon' } },
    ],
  },
  rocket: {
    id: 'rocket',
    name: { fr: 'Fusée', en: 'Rocket' },
    icon: '🚀',
    tagline: { fr: 'Décollage immédiat', en: 'Ready for take-off' },
    zones: [
      { id: 'fuel', icon: '⛽', label: { fr: 'Carburant', en: 'Fuel' }, hint: { fr: 'Ce qui nous propulse', en: 'What drives us' } },
      { id: 'planet', icon: '🪐', label: { fr: 'Planète', en: 'Planet' }, hint: { fr: 'Notre objectif', en: 'Our goal' } },
      { id: 'debris', icon: '🛰️', label: { fr: 'Débris', en: 'Space junk' }, hint: { fr: 'Ce qui nous freine', en: 'What holds us back' } },
      { id: 'asteroids', icon: '☄️', label: { fr: 'Astéroïdes', en: 'Asteroids' }, hint: { fr: 'Les risques sur la trajectoire', en: 'The risks on our way' } },
    ],
  },
};

// Optional local themes (shared/themes.local.js, ignored by Git): loaded only when the file exists.
const local = await import('./themes.local.js').catch(() => null);
if (local?.LOCAL_THEMES) Object.assign(THEMES, local.LOCAL_THEMES);

// Canvas geometry, shared so the server can place tickets and check moves.
// Zones follow the theme's zone order: top-left, top-right, bottom-left, bottom-right.
export const SCENE = { w: 2400, h: 1500 };
export const POSTIT = { w: 170, h: 112, gap: 16, header: 96 };
export const ZONE_RECTS = [
  { x: 80, y: 80, w: 1000, h: 580 },
  { x: 1320, y: 80, w: 1000, h: 580 },
  { x: 80, y: 820, w: 1000, h: 600 },
  { x: 1320, y: 820, w: 1000, h: 600 },
];
export const zoneRect = (theme, zoneId) => ZONE_RECTS[theme.zones.findIndex((z) => z.id === zoneId)];
export const CANVAS_PHASES = ['writing', 'exposition', 'sorting'];

export const PHASES = [
  { id: 'lobby', label: { fr: 'Accueil', en: 'Welcome' }, icon: '👋' },
  { id: 'icebreaker', label: { fr: 'Ice breaker', en: 'Ice breaker' }, icon: '🎲' },
  { id: 'writing', label: { fr: 'Écriture', en: 'Writing' }, icon: '✍️' },
  { id: 'exposition', label: { fr: 'Exposition', en: 'Presentation' }, icon: '🎡' },
  { id: 'sorting', label: { fr: 'Tri', en: 'Voting' }, icon: '📊' },
  { id: 'actions', label: { fr: 'Plan d’action', en: 'Action plan' }, icon: '🎯' },
  { id: 'next', label: { fr: 'Prochain animateur', en: 'Next host' }, icon: '🎰' },
  { id: 'end', label: { fr: 'Fin', en: 'End' }, icon: '🏁' },
];

export const REACTIONS = [
  { id: 'thumb', emoji: '👍', points: 1, label: { fr: 'D’accord', en: 'I agree' } },
  { id: 'hundred', emoji: '💯', points: 1, label: { fr: '100 %', en: '100%' } },
  { id: 'heart', emoji: '❤️', points: 1, label: { fr: 'J’adore', en: 'I love it' } },
  { id: 'laugh', emoji: '😂', points: 0, label: { fr: 'Ça me fait rire', en: 'Funny' } },
  { id: 'think', emoji: '🤔', points: 0, label: { fr: 'À creuser', en: 'Worth a closer look' } },
];

export const AVATARS = [
  '🐼', '🦊', '🐸', '🐨', '🐯', '🦁', '🐵', '🐧',
  '🦉', '🐙', '🦄', '🐝', '🐢', '🦖', '🐳', '🦩',
  '🐹', '🐰', '🐻', '🐷', '🐮', '🦦', '🦥', '🐌',
];

export const AVATAR_COLORS = [
  '#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#a0c4ff', '#bdb2ff',
  '#ffc6ff', '#ffadad', '#d0f4de', '#e4c1f9', '#fcf6bd', '#a9def9',
];
