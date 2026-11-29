// Team logo URLs from ESPN's CDN. These are stable public URLs used by
// ESPN's own apps. Most of our team abbreviations match ESPN's directly;
// the ones that don't get remapped below.
const ESPN_ABBR_MAP = {
  WAS: 'wsh', // Washington Commanders
};

export function teamLogoUrl(abbr) {
  if (!abbr) return null;
  const upper = String(abbr).toUpperCase();
  const key = ESPN_ABBR_MAP[upper] || upper.toLowerCase();
  return `https://a.espncdn.com/i/teamlogos/nfl/500/${key}.png`;
}

// ---------------------------------------------------------------------------
// Team identity (mirrors server/src/data/nfl-teams.json). The franchise the
// user runs colors its masthead; everything else stays GM Desk neutral.
export const TEAMS = {
  ARI: { city: "Arizona", name: "Cardinals", conf: "NFC", div: "West", primary: "#97233F", secondary: "#000000" },
  ATL: { city: "Atlanta", name: "Falcons", conf: "NFC", div: "South", primary: "#A71930", secondary: "#000000" },
  BAL: { city: "Baltimore", name: "Ravens", conf: "AFC", div: "North", primary: "#241773", secondary: "#9E7C0C" },
  BUF: { city: "Buffalo", name: "Bills", conf: "AFC", div: "East", primary: "#00338D", secondary: "#C60C30" },
  CAR: { city: "Carolina", name: "Panthers", conf: "NFC", div: "South", primary: "#0085CA", secondary: "#101820" },
  CHI: { city: "Chicago", name: "Bears", conf: "NFC", div: "North", primary: "#0B162A", secondary: "#C83803" },
  CIN: { city: "Cincinnati", name: "Bengals", conf: "AFC", div: "North", primary: "#FB4F14", secondary: "#000000" },
  CLE: { city: "Cleveland", name: "Browns", conf: "AFC", div: "North", primary: "#311D00", secondary: "#FF3C00" },
  DAL: { city: "Dallas", name: "Cowboys", conf: "NFC", div: "East", primary: "#003594", secondary: "#869397" },
  DEN: { city: "Denver", name: "Broncos", conf: "AFC", div: "West", primary: "#FB4F14", secondary: "#002244" },
  DET: { city: "Detroit", name: "Lions", conf: "NFC", div: "North", primary: "#0076B6", secondary: "#B0B7BC" },
  GB: { city: "Green Bay", name: "Packers", conf: "NFC", div: "North", primary: "#203731", secondary: "#FFB612" },
  HOU: { city: "Houston", name: "Texans", conf: "AFC", div: "South", primary: "#03202F", secondary: "#A71930" },
  IND: { city: "Indianapolis", name: "Colts", conf: "AFC", div: "South", primary: "#002C5F", secondary: "#A2AAAD" },
  JAX: { city: "Jacksonville", name: "Jaguars", conf: "AFC", div: "South", primary: "#101820", secondary: "#D7A22A" },
  KC: { city: "Kansas City", name: "Chiefs", conf: "AFC", div: "West", primary: "#E31837", secondary: "#FFB81C" },
  LAC: { city: "Los Angeles", name: "Chargers", conf: "AFC", div: "West", primary: "#0080C6", secondary: "#FFC20E" },
  LAR: { city: "Los Angeles", name: "Rams", conf: "NFC", div: "West", primary: "#003594", secondary: "#FFA300" },
  LV: { city: "Las Vegas", name: "Raiders", conf: "AFC", div: "West", primary: "#000000", secondary: "#A5ACAF" },
  MIA: { city: "Miami", name: "Dolphins", conf: "AFC", div: "East", primary: "#008E97", secondary: "#FC4C02" },
  MIN: { city: "Minnesota", name: "Vikings", conf: "NFC", div: "North", primary: "#4F2683", secondary: "#FFC62F" },
  NE: { city: "New England", name: "Patriots", conf: "AFC", div: "East", primary: "#002244", secondary: "#C60C30" },
  NO: { city: "New Orleans", name: "Saints", conf: "NFC", div: "South", primary: "#D3BC8D", secondary: "#101820" },
  NYG: { city: "New York", name: "Giants", conf: "NFC", div: "East", primary: "#0B2265", secondary: "#A71930" },
  NYJ: { city: "New York", name: "Jets", conf: "AFC", div: "East", primary: "#125740", secondary: "#000000" },
  PHI: { city: "Philadelphia", name: "Eagles", conf: "NFC", div: "East", primary: "#004C54", secondary: "#A5ACAF" },
  PIT: { city: "Pittsburgh", name: "Steelers", conf: "AFC", div: "North", primary: "#FFB612", secondary: "#101820" },
  SEA: { city: "Seattle", name: "Seahawks", conf: "NFC", div: "West", primary: "#002244", secondary: "#69BE28" },
  SF: { city: "San Francisco", name: "49ers", conf: "NFC", div: "West", primary: "#AA0000", secondary: "#B3995D" },
  TB: { city: "Tampa Bay", name: "Buccaneers", conf: "NFC", div: "South", primary: "#D50A0A", secondary: "#FF7900" },
  TEN: { city: "Tennessee", name: "Titans", conf: "AFC", div: "South", primary: "#0C2340", secondary: "#4B92DB" },
  WAS: { city: "Washington", name: "Commanders", conf: "NFC", div: "East", primary: "#5A1414", secondary: "#FFB612" },
};

export const TEAM_IDS = Object.keys(TEAMS);
export const teamName = (abbr) => (TEAMS[abbr] ? `${TEAMS[abbr].city} ${TEAMS[abbr].name}` : abbr);

// Divisions in broadcast order, for pickers.
export const DIVISIONS = ['AFC East', 'AFC North', 'AFC South', 'AFC West', 'NFC East', 'NFC North', 'NFC South', 'NFC West']
  .map((label) => {
    const [conf, div] = label.split(' ');
    return { label, teams: TEAM_IDS.filter((id) => TEAMS[id].conf === conf && TEAMS[id].div === div) };
  });

function luminance(hex) {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Masthead colors for a team: ground = primary, ink = white or near-black
// (whichever reads at 4.5:1), stripe = secondary unless it disappears against
// the primary (then white). Returned as CSS custom properties.
export function teamTheme(abbr) {
  const t = TEAMS[abbr];
  if (!t) return {};
  const ink = contrast(t.primary, '#ffffff') >= 4.5 ? '#ffffff' : '#0c1118';
  const nearBlack = luminance(t.secondary) < 0.02;
  const stripe = !nearBlack && contrast(t.primary, t.secondary) >= 1.8 ? t.secondary : '#ffffff';
  return { '--team': t.primary, '--team-ink': ink, '--team-stripe': stripe };
}
