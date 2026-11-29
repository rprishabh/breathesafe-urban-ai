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
