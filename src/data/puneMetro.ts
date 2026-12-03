export type MetroLine = 'PURPLE' | 'AQUA' | 'INTERCHANGE';

export interface MetroStation {
  id: string;
  name: string;
  marathiName: string;
  line: MetroLine;
  lines: ('PURPLE' | 'AQUA')[];
  lat: number;
  lng: number;
  interchange: boolean;
  aliases?: string[];
  /** Schematic SVG coordinates on a 900x480 canvas */
  svgX: number;
  svgY: number;
  orderPurple?: number;
  orderAqua?: number;
}

export interface LandmarkPreset {
  id: string;
  name: string;
  areaLabel: string;
  lat: number;
  lng: number;
  preferredStationId: string;
  aliases: string[];
}

export const PUNE_METRO_STATIONS: MetroStation[] = [
  // Purple Line (North-South: PCMC Bhavan -> Swargate, verified coordinates)
  {
    id: 'pcmc-bhavan',
    name: 'PCMC Bhavan',
    marathiName: 'पीसीएमसी भवन',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.6294,
    lng: 73.8033,
    interchange: false,
    aliases: ['pcmc', 'pimpri chinchwad', 'pimpri'],
    svgX: 190,
    svgY: 54,
    orderPurple: 0,
  },
  {
    id: 'sant-tukaram-nagar',
    name: 'Sant Tukaram Nagar',
    marathiName: 'संत तुकाराम नगर',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.6146,
    lng: 73.8158,
    interchange: false,
    aliases: ['tukaram nagar', 'vallabh nagar'],
    svgX: 222,
    svgY: 74,
    orderPurple: 1,
  },
  {
    id: 'bhosari',
    name: 'Bhosari (Nashik Phata)',
    marathiName: 'भोसरी (नाशिक फाटा)',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.608,
    lng: 73.818,
    interchange: false,
    aliases: ['bhosari', 'nashik phata'],
    svgX: 254,
    svgY: 94,
    orderPurple: 2,
  },
  {
    id: 'kasarwadi',
    name: 'Kasarwadi',
    marathiName: 'कासारवाडी',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5997,
    lng: 73.8273,
    interchange: false,
    svgX: 286,
    svgY: 114,
    orderPurple: 3,
  },
  {
    id: 'phugewadi',
    name: 'Phugewadi',
    marathiName: 'फुगेवाडी',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5912,
    lng: 73.8312,
    interchange: false,
    svgX: 318,
    svgY: 134,
    orderPurple: 4,
  },
  {
    id: 'dapodi',
    name: 'Dapodi',
    marathiName: 'दापोडी',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5838,
    lng: 73.8338,
    interchange: false,
    svgX: 350,
    svgY: 154,
    orderPurple: 5,
  },
  {
    id: 'bopodi',
    name: 'Bopodi',
    marathiName: 'बोपोडी',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5697,
    lng: 73.8381,
    interchange: false,
    svgX: 382,
    svgY: 174,
    orderPurple: 6,
  },
  {
    id: 'khadki',
    name: 'Khadki',
    marathiName: 'खडकी',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5623,
    lng: 73.8418,
    interchange: false,
    svgX: 414,
    svgY: 194,
    orderPurple: 7,
  },
  {
    id: 'range-hills',
    name: 'Range Hills',
    marathiName: 'रेंज हिल्स',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5498,
    lng: 73.8442,
    interchange: false,
    svgX: 446,
    svgY: 214,
    orderPurple: 8,
  },
  {
    id: 'shivaji-nagar',
    name: 'Shivaji Nagar',
    marathiName: 'शिवाजी नगर',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5327,
    lng: 73.8496,
    interchange: false,
    aliases: ['shivajinagar'],
    svgX: 465,
    svgY: 238,
    orderPurple: 9,
  },
  // Civil Court / District Court Interchange (Purple + Aqua)
  {
    id: 'civil-court',
    name: 'Civil Court',
    marathiName: 'दिवाणी न्यायालय',
    line: 'INTERCHANGE',
    lines: ['PURPLE', 'AQUA'],
    lat: 18.5269,
    lng: 73.858,
    interchange: true,
    aliases: ['district court', 'civil court interchange', 'diwani nyayalaya'],
    svgX: 482,
    svgY: 268,
    orderPurple: 10,
    orderAqua: 8,
  },
  {
    id: 'kasba-peth',
    name: 'Kasba Peth (Budhwar Peth)',
    marathiName: 'कसबा पेठ',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5214,
    lng: 73.8595,
    interchange: false,
    aliases: ['kasba peth', 'budhwar peth'],
    svgX: 482,
    svgY: 320,
    orderPurple: 11,
  },
  {
    id: 'mandai',
    name: 'Mahatma Phule Mandai',
    marathiName: 'महात्मा फुले मंडई',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.5127,
    lng: 73.8574,
    interchange: false,
    aliases: ['mandai'],
    svgX: 482,
    svgY: 372,
    orderPurple: 12,
  },
  {
    id: 'swargate',
    name: 'Swargate',
    marathiName: 'स्वारगेट',
    line: 'PURPLE',
    lines: ['PURPLE'],
    lat: 18.4996,
    lng: 73.8578,
    interchange: false,
    svgX: 482,
    svgY: 426,
    orderPurple: 13,
  },

  // Aqua Line (East-West: Vanaz -> Ramwadi, 16 stations in exact sequence)
  {
    id: 'vanaz',
    name: 'Vanaz',
    marathiName: 'वनाझ',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.5071,
    lng: 73.8053,
    interchange: false,
    svgX: 54,
    svgY: 368,
    orderAqua: 0,
  },
  {
    id: 'anand-nagar',
    name: 'Anand Nagar',
    marathiName: 'आनंद नगर',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.50961,
    lng: 73.81408,
    interchange: false,
    svgX: 106,
    svgY: 344,
    orderAqua: 1,
  },
  {
    id: 'ideal-colony',
    name: 'Ideal Colony',
    marathiName: 'आयडियल कॉलनी',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.5091,
    lng: 73.82208,
    interchange: false,
    aliases: ['paud phata'],
    svgX: 158,
    svgY: 320,
    orderAqua: 2,
  },
  {
    id: 'nal-stop',
    name: 'Nal Stop (SNDT)',
    marathiName: 'नळ स्टॉप',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.50725,
    lng: 73.82867,
    interchange: false,
    aliases: ['nal stop', 'sndt college', 'sndt'],
    svgX: 212,
    svgY: 298,
    orderAqua: 3,
  },
  {
    id: 'garware-college',
    name: 'Garware College',
    marathiName: 'गरवारे कॉलेज',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.51204,
    lng: 73.83799,
    interchange: false,
    svgX: 268,
    svgY: 280,
    orderAqua: 4,
  },
  {
    id: 'deccan-gymkhana',
    name: 'Deccan Gymkhana',
    marathiName: 'डेक्कन जिमखाना',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.5163,
    lng: 73.8445,
    interchange: false,
    aliases: ['deccan'],
    svgX: 322,
    svgY: 268,
    orderAqua: 5,
  },
  {
    id: 'sambhaji-udyan',
    name: 'Chhatrapati Sambhaji Udyan',
    marathiName: 'छत्रपती संभाजी उद्यान',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.52014,
    lng: 73.84761,
    interchange: false,
    aliases: ['sambhaji udyan', 'sambhaji park'],
    svgX: 376,
    svgY: 268,
    orderAqua: 6,
  },
  {
    id: 'pmc-bhavan',
    name: 'PMC Bhavan',
    marathiName: 'पीएमसी भवन',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.5227,
    lng: 73.8535,
    interchange: false,
    aliases: ['pmc', 'pune municipal corporation', 'manapa'],
    svgX: 430,
    svgY: 268,
    orderAqua: 7,
  },
  {
    id: 'mangalwar-peth',
    name: 'Mangalwar Peth',
    marathiName: 'मंगळवार पेठ',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.53007,
    lng: 73.8651,
    interchange: false,
    svgX: 540,
    svgY: 268,
    orderAqua: 9,
  },
  {
    id: 'pune-railway-station',
    name: 'Pune Railway Station',
    marathiName: 'पुणे रेल्वे स्टेशन',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.52967,
    lng: 73.87258,
    interchange: false,
    aliases: ['pune station', 'pune junction'],
    svgX: 598,
    svgY: 256,
    orderAqua: 10,
  },
  {
    id: 'ruby-hall-clinic',
    name: 'Ruby Hall Clinic',
    marathiName: 'रुबी हॉल क्लिनिक',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.53263,
    lng: 73.8778,
    interchange: false,
    aliases: ['ruby hall'],
    svgX: 650,
    svgY: 236,
    orderAqua: 11,
  },
  {
    id: 'bund-garden',
    name: 'Bund Garden',
    marathiName: 'बंड गार्डन',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.54016,
    lng: 73.8832,
    interchange: false,
    svgX: 702,
    svgY: 214,
    orderAqua: 12,
  },
  {
    id: 'yerwada',
    name: 'Yerwada',
    marathiName: 'येरवडा',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.5453,
    lng: 73.88662,
    interchange: false,
    aliases: ['yerawada'],
    svgX: 752,
    svgY: 192,
    orderAqua: 13,
  },
  {
    id: 'kalyani-nagar',
    name: 'Kalyani Nagar',
    marathiName: 'कल्याणी नगर',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.54437,
    lng: 73.90573,
    interchange: false,
    svgX: 800,
    svgY: 170,
    orderAqua: 14,
  },
  {
    id: 'ramwadi',
    name: 'Ramwadi',
    marathiName: 'रामवाडी',
    line: 'AQUA',
    lines: ['AQUA'],
    lat: 18.5576,
    lng: 73.909,
    interchange: false,
    aliases: ['ram wadi'],
    svgX: 848,
    svgY: 148,
    orderAqua: 15,
  },
];

export const PUNE_LANDMARKS: LandmarkPreset[] = [
  {
    id: 'shaniwar-peth',
    name: 'Shaniwar Peth',
    areaLabel: 'Shaniwar Wada & Old Pune',
    lat: 18.5196,
    lng: 73.8553,
    preferredStationId: 'pmc-bhavan',
    aliases: ['shaniwar peth', 'shaniwar wada', 'shanivar peth', 'shanivar wada', 'शनिवार पेठ', 'शनिवारवाडा'],
  },
  {
    id: 'fc-road',
    name: 'FC Road',
    areaLabel: 'Fergusson College Road',
    lat: 18.5222,
    lng: 73.8414,
    preferredStationId: 'deccan-gymkhana',
    aliases: ['fc road', 'fergusson college road', 'goodluck cafe', 'एफसी रोड'],
  },
  {
    id: 'dagdusheth',
    name: 'Dagdusheth',
    areaLabel: 'Dagdusheth Halwai Ganpati',
    lat: 18.5165,
    lng: 73.8561,
    preferredStationId: 'kasba-peth',
    aliases: ['dagdusheth', 'dagdusheth ganpati', 'dagdusheth halwai', 'दगडूशेठ'],
  },
  {
    id: 'koregaon-park',
    name: 'Koregaon Park',
    areaLabel: 'Lane 5 & Osho Ashram',
    lat: 18.5362,
    lng: 73.8939,
    preferredStationId: 'bund-garden',
    aliases: ['koregaon park', 'lane 5 koregaon park', 'कोरेगाव पार्क'],
  },
];

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestStation(
  lat: number,
  lng: number
): { station: MetroStation; distanceKm: number } {
  let best = PUNE_METRO_STATIONS[0];
  let minDist = Infinity;

  for (const station of PUNE_METRO_STATIONS) {
    const d = haversineKm(lat, lng, station.lat, station.lng);
    if (d < minDist) {
      minDist = d;
      best = station;
    }
  }

  return { station: best, distanceKm: minDist };
}

export function getStationByNameOrId(query: string): MetroStation | undefined {
  const normalized = query.trim().toLowerCase();
  const compact = normalized
    .replace(/\b(pune\s+)?metro(\s+station)?\b/g, '')
    .replace(/\bstation\b/g, '')
    .replace(/[^a-z0-9]/g, '');

  return PUNE_METRO_STATIONS.find((s) => {
    const nameLower = s.name.toLowerCase();
    const nameCompact = nameLower.replace(' (budhwar peth)', '').replace(' (sndt)', '').replace(/[^a-z0-9]/g, '');
    const idCompact = s.id.replace(/[^a-z0-9]/g, '');
    if (s.id === normalized || nameLower === normalized) return true;
    if (s.aliases?.some((a) => a === normalized || a.replace(/[^a-z0-9]/g, '') === compact)) {
      return true;
    }
    if (compact.length >= 3 && (nameCompact.includes(compact) || idCompact.includes(compact))) {
      return true;
    }
    return false;
  });
}

export interface ComputedRoute {
  origin: MetroStation;
  destination: MetroStation;
  interchange: MetroStation | null;
  stops: MetroStation[];
  stopCount: number;
  farePerPassenger: number;
  estimatedMinutes: number;
  walkingMinutesToLandmark: number;
}

function getLineSlice(
  line: 'PURPLE' | 'AQUA',
  startId: string,
  endId: string
): MetroStation[] {
  const ordered = PUNE_METRO_STATIONS.filter((s) => s.lines.includes(line)).sort((a, b) =>
    line === 'PURPLE'
      ? (a.orderPurple ?? 0) - (b.orderPurple ?? 0)
      : (a.orderAqua ?? 0) - (b.orderAqua ?? 0)
  );
  const startIdx = ordered.findIndex((s) => s.id === startId);
  const endIdx = ordered.findIndex((s) => s.id === endId);
  if (startIdx === -1 || endIdx === -1) return [];
  if (startIdx <= endIdx) return ordered.slice(startIdx, endIdx + 1);
  return ordered.slice(endIdx, startIdx + 1).reverse();
}

export function computeMetroRoute(
  originId: string,
  destinationId: string,
  landmarkCoords?: { lat: number; lng: number }
): ComputedRoute {
  const origin =
    PUNE_METRO_STATIONS.find((s) => s.id === originId) ??
    PUNE_METRO_STATIONS.find((s) => s.id === 'vanaz')!;
  const destination =
    PUNE_METRO_STATIONS.find((s) => s.id === destinationId) ??
    PUNE_METRO_STATIONS.find((s) => s.id === 'pmc-bhavan')!;

  const sharedLine = origin.lines.find((line) => destination.lines.includes(line));
  let stops: MetroStation[] = [];
  let interchange: MetroStation | null = null;

  if (sharedLine) {
    stops = getLineSlice(sharedLine, origin.id, destination.id);
  } else {
    const civilCourt = PUNE_METRO_STATIONS.find((s) => s.id === 'civil-court')!;
    const firstLine = origin.lines[0];
    const secondLine = destination.lines[0];
    const leg1 = getLineSlice(firstLine, origin.id, civilCourt.id);
    const leg2 = getLineSlice(secondLine, civilCourt.id, destination.id);
    stops = [...leg1, ...leg2.slice(1)];
    interchange = civilCourt;
  }

  if (stops.length === 0) {
    stops = [origin];
  }

  const hopCount = Math.max(0, stops.length - 1);
  const farePerPassenger =
    hopCount === 0
      ? 10
      : hopCount <= 2
        ? 10
        : hopCount <= 5
          ? 20
          : hopCount <= 9
            ? 25
            : hopCount <= 13
              ? 30
              : 35;

  const estimatedMinutes = Math.max(4, hopCount * 2 + (interchange ? 4 : 0));
  const walkingKm = landmarkCoords
    ? haversineKm(destination.lat, destination.lng, landmarkCoords.lat, landmarkCoords.lng)
    : 0.25;
  const walkingMinutesToLandmark = Math.max(2, Math.round(walkingKm * 12));

  return {
    origin,
    destination,
    interchange,
    stops,
    stopCount: stops.length,
    farePerPassenger,
    estimatedMinutes,
    walkingMinutesToLandmark,
  };
}
