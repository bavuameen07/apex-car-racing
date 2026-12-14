// Track definitions. Points are [x, z] control points (metres) of a closed loop,
// listed in racing direction. Validated by tests/tracks.test.mjs (no self
// intersection, minimum corner radius).

export const TRACKS = [
  {
    id: 'metro',
    name: 'Metro Expressway',
    location: 'Modern city highway',
    description: 'Wide multi-lane highway loop through a glass-and-steel downtown.',
    roadWidth: 18,
    defaultLaps: 3,
    checkpoints: 14,
    scenery: 'city',
    time: 'day',
    points: [
      [0, 0], [260, 0], [470, 10], [600, 70], [650, 190], [610, 320], [500, 380],
      [380, 360], [300, 290], [200, 270], [110, 330], [10, 420], [-140, 430],
      [-260, 360], [-300, 230], [-250, 90], [-140, 15],
    ],
  },
  {
    id: 'alpine',
    name: 'Alpine Pass',
    location: 'Mountain racing road',
    description: 'Narrow, technical switchbacks beneath snow-capped peaks.',
    roadWidth: 13,
    defaultLaps: 3,
    checkpoints: 16,
    scenery: 'mountain',
    time: 'day',
    points: [
      [0, 0], [180, -20], [300, 40], [330, 160], [250, 240], [140, 230], [90, 300],
      [150, 390], [290, 420], [380, 520], [330, 640], [180, 660], [40, 600],
      [-30, 480], [-150, 450], [-260, 520], [-370, 470], [-380, 330], [-280, 250],
      [-200, 140], [-150, 30],
    ],
  },
  {
    id: 'neon',
    name: 'Neon Circuit',
    location: 'Night city circuit',
    description: 'Street circuit after dark. Tight 90s between neon towers.',
    roadWidth: 15,
    defaultLaps: 3,
    checkpoints: 14,
    scenery: 'neon',
    time: 'night',
    points: [
      [0, 0], [220, 0], [300, 30], [320, 110], [320, 230], [360, 300], [450, 320],
      [500, 390], [470, 480], [360, 510], [200, 500], [140, 440], [130, 340],
      [60, 290], [-60, 300], [-140, 360], [-240, 330], [-270, 220], [-230, 110],
      [-140, 30],
    ],
  },
  {
    id: 'grandprix',
    name: 'Grand Prix Ring',
    location: 'Professional racing circuit',
    description: 'FIA-style circuit: long main straight, hairpin and fast esses.',
    roadWidth: 16,
    defaultLaps: 3,
    checkpoints: 16,
    scenery: 'circuit',
    time: 'day',
    points: [
      [0, 0], [380, 0], [520, 20], [580, 100], [540, 180], [430, 200], [380, 260],
      [420, 340], [520, 380], [560, 470], [480, 540], [330, 520], [230, 440],
      [150, 470], [60, 560], [-80, 560], [-170, 470], [-160, 360], [-240, 280],
      [-250, 140], [-170, 40],
    ],
  },
  {
    id: 'coastal',
    name: 'Coastal Highway',
    location: 'Coastal highway',
    description: 'Sweeping clifftop curves along the ocean at golden hour.',
    roadWidth: 15,
    defaultLaps: 3,
    checkpoints: 16,
    scenery: 'coast',
    time: 'sunset',
    points: [
      [0, 0], [200, -30], [400, -20], [600, 40], [760, 150], [800, 300], [720, 420],
      [560, 440], [440, 380], [320, 400], [200, 470], [40, 470], [-100, 400],
      [-160, 270], [-140, 120],
    ],
  },
];

export const TRACK_IDS = TRACKS.map((t) => t.id);

export function getTrackDef(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}
