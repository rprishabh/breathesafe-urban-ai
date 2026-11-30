/**
 * Deeply freezes an object or array graph so constants cannot be mutated at runtime.
 * @param {*} target Value to freeze.
 * @returns {*} Deeply frozen value.
 */
export function deepFreeze(target) {
  if (target === null || typeof target !== 'object') {
    return target;
  }
  const propNames = Object.getOwnPropertyNames(target);
  for (const name of propNames) {
    deepFreeze(target[name]);
  }
  return Object.freeze(target);
}

export const HOME_AIR_DEFENSES = deepFreeze({
  none: { id: 'none', label: 'None / Open Windows', infiltrationRatio: 0.78 },
  wet_seal: { id: 'wet_seal', label: 'Wet-Mop & Draft-Seal', infiltrationRatio: 0.58 },
  corsi_rosenthal: {
    id: 'corsi_rosenthal',
    label: 'DIY Corsi-Rosenthal Box Fan',
    infiltrationRatio: 0.26,
  },
  hepa: { id: 'hepa', label: 'HEPA Purifier', infiltrationRatio: 0.18 },
});

export const BUDGET_TIERS = deepFreeze({
  free: { id: 'free', label: '₹0 Free Only' },
  diy: { id: 'diy', label: 'Low-Cost DIY' },
  all: { id: 'all', label: 'All Options' },
});

export const SUPPORTED_LANGUAGES = deepFreeze({
  en: { id: 'en', label: 'English', speechLang: 'en-IN' },
  hi: { id: 'hi', label: 'Hindi (हिन्दी)', speechLang: 'hi-IN' },
  mr: { id: 'mr', label: 'Marathi (मराठी)', speechLang: 'mr-IN' },
  bn: { id: 'bn', label: 'Bengali (বাংলা)', speechLang: 'bn-IN' },
  ta: { id: 'ta', label: 'Tamil (தமிழ்)', speechLang: 'ta-IN' },
});

export const SIMULATOR_CHOICES = deepFreeze([
  {
    id: 'safe_window_ventilation',
    title: 'Ventilate Strictly During AI Safe-Dispersion Window',
    summary:
      'Keep windows sealed during morning/evening inversion locks and cross-ventilate only in the peak 2h mixing window.',
    tier: 'free',
    ingressReduction: 0.32,
  },
  {
    id: 'wet_mop_no_incense',
    title: 'Switch to Wet Mopping & Stop Indoor Incense/Dhoop',
    summary:
      'Eliminates indoor combustion plumes and avoids resuspending settled toxic dust by dry sweeping.',
    tier: 'free',
    indoorSourceReduction: 0.38,
    resuspensionReduction: 0.18,
  },
  {
    id: 'kitchen_exhaust_induction',
    title: 'Run Kitchen Exhaust / Switch to Induction Cooking',
    summary: 'Cuts indoor NO2 surges and ultrafine cooking particulates during high-smog evenings.',
    tier: 'diy',
    cookingPmReduction: 0.82,
  },
  {
    id: 'metro_carpool_commute',
    title: 'Swap Commute to Metro/Carpool 3+ Days/Week',
    summary:
      'Directly reduces tailpipe CO2 and brake/exhaust PM2.5 emitted into your neighborhood airshed.',
    tier: 'free',
    swappedDaysPerWeek: 3,
  },
  {
    id: 'green_buffered_route',
    title: 'Take 5-Meter Green-Buffered Route Away from Main Road',
    summary:
      'CityAirQ finding: walking/cycling >=5m behind roadside trees cuts personal PM exposure up to 3x and corridor CO2 by 35%.',
    tier: 'free',
    personalExposureReduction: 0.66,
  },
  {
    id: 'corsi_hepa_filtration',
    title: 'Deploy Budget DIY Corsi-Rosenthal Box Fan or HEPA Filter',
    summary: 'Recirculates indoor air through MERV-13/HEPA media, lowering indoor PM2.5 by 60-80%.',
    tier: 'diy',
    filtrationEfficiency: 0.68,
  },
]);

export const INDOOR_HACKS_CATALOG = deepFreeze([
  {
    tier: 'free',
    cost: '₹0',
    title: 'Inversion-Timed Window Discipline',
    detail:
      'Seal balcony and exhaust gaps during morning/night inversion lock; open opposite windows solely during the 2-hour midday mixing peak.',
  },
  {
    tier: 'free',
    cost: '₹0',
    title: 'Damp Microfiber Mopping + Shoe-Free Entry',
    detail:
      'Trap settled heavy metals and soot with damp mopping instead of dry brooms, and leave outdoor footwear at the threshold.',
  },
  {
    tier: 'diy',
    cost: '₹1,400–₹2,200',
    title: 'DIY Corsi-Rosenthal Box Fan Cube',
    detail:
      'Tape four MERV-13 pleated filters around a standard 50W box fan with a cardboard shroud to achieve HEPA-grade CADR at 15% cost.',
  },
  {
    tier: 'diy',
    cost: '₹250–₹600',
    title: 'Silicone Door Sweeps & Wet Towel Draft Seals',
    detail:
      'Block ground-level smog infiltration through poorly fitted door undercuts and balcony sliding tracks.',
  },
  {
    tier: 'upgrade',
    cost: '₹8,500+',
    title: 'True H13 HEPA + Activated Carbon Purifier',
    detail:
      'Size CADR to at least 4.8 air changes/hour in bedrooms where children, pregnant mothers, or seniors sleep 8+ hours.',
  },
  {
    tier: 'upgrade',
    cost: '₹2,800+',
    title: 'Single-Burner Induction + Exhaust Hood',
    detail:
      'Eliminate indoor NO2 and formaldehyde combustion spikes when outdoor smog prevents opening kitchen windows.',
  },
]);

export const ROOM_PRESETS = deepFreeze([
  { id: 'child_bedroom', label: 'Child Bedroom 14 m²', areaSqm: 14, ceilingM: 2.8 },
  { id: 'living_room', label: 'Living Room 28 m²', areaSqm: 28, ceilingM: 3.0 },
  { id: 'elderly_room', label: 'Elderly Room 18 m²', areaSqm: 18, ceilingM: 2.8 },
  { id: 'kitchen_utility', label: 'Kitchen Utility 10 m²', areaSqm: 10, ceilingM: 2.7 },
]);

export const DAO_CATEGORIES = deepFreeze([
  'Smoke-Free Air',
  'Safe Commutes',
  'Dust & Sweeping',
  'Vulnerable Care',
]);

export const INITIAL_DAO_PROPOSALS = deepFreeze([
  {
    id: 'dao-burning-pact',
    title: 'Zero Backyard & Waste Burning Pact',
    category: 'Smoke-Free Air',
    votesFor: 18,
    votesAgainst: 2,
    quorumTarget: 20,
    participants: 24,
    weeklyCo2Kg: 34.5,
    weeklyPm25Mg: 4200,
    status: 'Active',
    discussions: [
      {
        id: 'note-1',
        author: 'Sector 14 RWA',
        text: 'Evening dry-leaf mulching bin arrives Saturday near Gate 2.',
      },
    ],
  },
  {
    id: 'dao-school-carpool',
    title: 'School-Zone Morning Carpool Corridors',
    category: 'Safe Commutes',
    votesFor: 22,
    votesAgainst: 3,
    quorumTarget: 20,
    participants: 31,
    weeklyCo2Kg: 58.2,
    weeklyPm25Mg: 3150,
    status: 'Quorum Reached',
    discussions: [
      {
        id: 'note-2',
        author: 'Parent Group',
        text: 'Three 07:30 AM parent carpools cut 18 idling drop-offs at North Gate.',
      },
    ],
  },
  {
    id: 'dao-wet-sweeping',
    title: 'Pre-Dawn Street Wet-Sweeping & Dust Control',
    category: 'Dust & Sweeping',
    votesFor: 15,
    votesAgainst: 1,
    quorumTarget: 20,
    participants: 19,
    weeklyCo2Kg: 9.6,
    weeklyPm25Mg: 5400,
    status: 'Active',
    discussions: [
      {
        id: 'note-3',
        author: 'Lane 4 Rep',
        text: 'Recycled greywater sprinkling scheduled at 05:45 AM before traffic peaks.',
      },
    ],
  },
  {
    id: 'dao-neighbor-checkin',
    title: 'Vulnerable Neighbor N95 & Seal Check-In',
    category: 'Vulnerable Care',
    votesFor: 19,
    votesAgainst: 1,
    quorumTarget: 20,
    participants: 27,
    weeklyCo2Kg: 12.0,
    weeklyPm25Mg: 2600,
    status: 'Active',
    discussions: [
      {
        id: 'note-4',
        author: 'Clinic Volunteer',
        text: 'Delivered 40 fitted kids N95 respirators & draft strips to Block C seniors.',
      },
    ],
  },
]);

export const BUDDY_PROFILES = deepFreeze({
  safe: {
    label: 'Safe to Play Out!',
    cls: 'is-safe',
    paths: [
      'M14 40h28a9 9 0 0 0 1-18 12 12 0 0 0-23-3 8 8 0 0 0-6 21z',
      'M28 11c2-5 8-7 11-5-1 4-5 7-11 5z',
      'M21 27c1-2 3-2 4 0',
      'M31 27c1-2 3-2 4 0',
      'M23 32c2.5 3.5 7.5 3.5 10 0',
    ],
  },
  caution: {
    label: 'Short Play Only',
    cls: 'is-caution',
    paths: [
      'M14 38h28a9 9 0 0 0 1-18 12 12 0 0 0-23-3 8 8 0 0 0-6 21z',
      'M21 25h3',
      'M32 25h3',
      'M24 30h8',
      'M17 35c7 2.5 15 2.5 22 0v5c-7 2-15 2-22 0z',
    ],
  },
  shield: {
    label: 'Indoor Hero Mode',
    cls: 'is-shield',
    paths: [
      'M28 6l16 6v12c0 12-7 21-16 26C19 45 12 36 12 24V12l16-6z',
      'M19 20l5 2',
      'M37 20l-5 2',
      'M21 25h2.5',
      'M32.5 25H35',
      'M20 31c4-2 12-2 16 0l-2.5 8.5c-3.5 2-7.5 2-11 0L20 31z',
      'M28 11v5',
      'M25.5 13.5h5',
    ],
  },
});
