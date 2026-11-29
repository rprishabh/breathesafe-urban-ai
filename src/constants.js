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

/** @type {readonly string[]} */
export const GEMINI_MODEL_PRIORITY = deepFreeze([
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
]);

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export const OPEN_METEO_ENDPOINTS = deepFreeze({
  geocoding: 'https://geocoding-api.open-meteo.com/v1/search',
  airQuality: 'https://air-quality-api.open-meteo.com/v1/air-quality',
  forecast: 'https://api.open-meteo.com/v1/forecast',
});

export const PRESET_CITIES = deepFreeze([
  { id: 'delhi', name: 'Delhi', country: 'India', admin1: 'NCT', latitude: 28.6139, longitude: 77.209 },
  { id: 'bhopal', name: 'Bhopal', country: 'India', admin1: 'Madhya Pradesh', latitude: 23.2599, longitude: 77.4126 },
  { id: 'gurugram', name: 'Gurugram', country: 'India', admin1: 'Haryana', latitude: 28.4595, longitude: 77.0266 },
  { id: 'kolkata', name: 'Kolkata', country: 'India', admin1: 'West Bengal', latitude: 22.5726, longitude: 88.3639 },
  { id: 'mumbai', name: 'Mumbai', country: 'India', admin1: 'Maharashtra', latitude: 19.076, longitude: 72.8777 },
  { id: 'bengaluru', name: 'Bengaluru', country: 'India', admin1: 'Karnataka', latitude: 12.9716, longitude: 77.5946 },
  { id: 'lahore', name: 'Lahore', country: 'Pakistan', admin1: 'Punjab', latitude: 31.5204, longitude: 74.3587 },
  { id: 'beijing', name: 'Beijing', country: 'China', admin1: 'Beijing', latitude: 39.9042, longitude: 116.4074 },
]);

export const US_AQI_PM25_BREAKPOINTS = deepFreeze([
  { cLow: 0, cHigh: 9.0, iLow: 0, iHigh: 50 },
  { cLow: 9.1, cHigh: 35.4, iLow: 51, iHigh: 100 },
  { cLow: 35.5, cHigh: 55.4, iLow: 101, iHigh: 150 },
  { cLow: 55.5, cHigh: 125.4, iLow: 151, iHigh: 200 },
  { cLow: 125.5, cHigh: 225.4, iLow: 201, iHigh: 300 },
  { cLow: 225.5, cHigh: 500.4, iLow: 301, iHigh: 500 },
]);

export const INDIA_NAQI_PM25_BREAKPOINTS = deepFreeze([
  { cLow: 0, cHigh: 30, iLow: 0, iHigh: 50 },
  { cLow: 30.1, cHigh: 60, iLow: 51, iHigh: 100 },
  { cLow: 60.1, cHigh: 90, iLow: 101, iHigh: 200 },
  { cLow: 90.1, cHigh: 120, iLow: 201, iHigh: 300 },
  { cLow: 120.1, cHigh: 250, iLow: 301, iHigh: 400 },
  { cLow: 250.1, cHigh: 500, iLow: 401, iHigh: 500 },
]);

export const AQI_CATEGORIES = deepFreeze([
  { max: 50, key: 'good', label: 'Good', advice: 'Safe for outdoor play and standard cross-ventilation.' },
  { max: 100, key: 'moderate', label: 'Moderate', advice: 'Sensitive individuals should limit prolonged roadside exertion.' },
  { max: 150, key: 'sensitive', label: 'Unhealthy for Sensitive', advice: 'Children, elderly, and asthma patients should stay indoors during peak haze.' },
  { max: 200, key: 'unhealthy', label: 'Unhealthy', advice: 'Shift exercise indoors and ventilate strictly during peak dispersion hours.' },
  { max: 300, key: 'very-unhealthy', label: 'Very Unhealthy', advice: 'Seal window drafts, run filtration, and require N95 masks outdoors.' },
  { max: 500, key: 'hazardous', label: 'Severe / Hazardous', advice: 'Emergency winter smog protocol: zero outdoor exertion and continuous indoor filtration.' },
]);

export const INVERSION_THRESHOLDS = deepFreeze({
  minPblMeters: 400,
  minVentilationCoeff: 6000,
  defaultFallbackPblMeters: 520,
});

export const SCIENTIFIC_BASELINES = deepFreeze({
  cigaretteEquivalentUgM3: 22,
  dailyInhalationM3: 14,
  greenBufferExposureFactor: 0.34,
  greenBufferCo2Factor: 0.65,
});

export const VULNERABILITY_GROUPS = deepFreeze({
  children: { id: 'children', label: 'Children (<12)', note: 'Developing lungs inhale more air per kg body weight.' },
  elderly: { id: 'elderly', label: 'Elderly (65+)', note: 'Higher cardiovascular and bronchial inflammation risk from PM2.5.' },
  asthma: { id: 'asthma', label: 'Asthma / Respiratory', note: 'NO2 and fine PM2.5 trigger acute airway constriction.' },
  pregnant: { id: 'pregnant', label: 'Pregnant', note: 'Ultrafine particulates cross placental barriers; keep indoor PM2.5 low.' },
  commuter: { id: 'commuter', label: 'Daily Outdoor Commuter', note: 'Peak exposure occurs within 5m of motorized traffic corridors.' },
});

export const COMMUTE_MODES = deepFreeze({
  solo_car: { id: 'solo_car', label: 'Solo Car', co2KgPerKm: 0.192, pm25MgPerKm: 28, exposureFactor: 1.15 },
  two_wheeler: { id: 'two_wheeler', label: 'Two-Wheeler', co2KgPerKm: 0.085, pm25MgPerKm: 22, exposureFactor: 1.35 },
  metro_bus: { id: 'metro_bus', label: 'Metro / Bus', co2KgPerKm: 0.035, pm25MgPerKm: 4, exposureFactor: 0.68 },
  walk_cycle: { id: 'walk_cycle', label: 'Walk / Cycle', co2KgPerKm: 0, pm25MgPerKm: 0, exposureFactor: 1.25 },
});

export const COOKING_SOURCES = deepFreeze({
  induction: { id: 'induction', label: 'Induction / Electric', indoorPmDelta: 3, indoorNo2Delta: 2 },
  lpg_exhaust: { id: 'lpg_exhaust', label: 'LPG + Exhaust Fan', indoorPmDelta: 12, indoorNo2Delta: 18 },
  lpg_no_exhaust: { id: 'lpg_no_exhaust', label: 'LPG Without Exhaust', indoorPmDelta: 32, indoorNo2Delta: 48 },
  solid_incense: { id: 'solid_incense', label: 'Solid Fuel / Frequent Incense', indoorPmDelta: 55, indoorNo2Delta: 35 },
});

export const HOME_AIR_DEFENSES = deepFreeze({
  none: { id: 'none', label: 'None / Open Windows', infiltrationRatio: 0.78 },
  wet_seal: { id: 'wet_seal', label: 'Wet-Mop & Draft-Seal', infiltrationRatio: 0.58 },
  corsi_rosenthal: { id: 'corsi_rosenthal', label: 'DIY Corsi-Rosenthal Box Fan', infiltrationRatio: 0.26 },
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
    summary: 'Keep windows sealed during morning/evening inversion locks and cross-ventilate only in the peak 2h mixing window.',
    tier: 'free',
    ingressReduction: 0.32,
  },
  {
    id: 'wet_mop_no_incense',
    title: 'Switch to Wet Mopping & Stop Indoor Incense/Dhoop',
    summary: 'Eliminates indoor combustion plumes and avoids resuspending settled toxic dust by dry sweeping.',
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
    summary: 'Directly reduces tailpipe CO2 and brake/exhaust PM2.5 emitted into your neighborhood airshed.',
    tier: 'free',
    swappedDaysPerWeek: 3,
  },
  {
    id: 'green_buffered_route',
    title: 'Take 5-Meter Green-Buffered Route Away from Main Road',
    summary: 'CityAirQ finding: walking/cycling >=5m behind roadside trees cuts personal PM exposure up to 3x and corridor CO2 by 35%.',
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
    detail: 'Seal balcony and exhaust gaps during morning/night inversion lock; open opposite windows solely during the 2-hour midday mixing peak.',
  },
  {
    tier: 'free',
    cost: '₹0',
    title: 'Damp Microfiber Mopping + Shoe-Free Entry',
    detail: 'Trap settled heavy metals and soot with damp mopping instead of dry brooms, and leave outdoor footwear at the threshold.',
  },
  {
    tier: 'diy',
    cost: '₹1,400–₹2,200',
    title: 'DIY Corsi-Rosenthal Box Fan Cube',
    detail: 'Tape four MERV-13 pleated filters around a standard 50W box fan with a cardboard shroud to achieve HEPA-grade CADR at 15% cost.',
  },
  {
    tier: 'diy',
    cost: '₹250–₹600',
    title: 'Silicone Door Sweeps & Wet Towel Draft Seals',
    detail: 'Block ground-level smog infiltration through poorly fitted door undercuts and balcony sliding tracks.',
  },
  {
    tier: 'upgrade',
    cost: '₹8,500+',
    title: 'True H13 HEPA + Activated Carbon Purifier',
    detail: 'Size CADR to at least 4.8 air changes/hour in bedrooms where children, pregnant mothers, or seniors sleep 8+ hours.',
  },
  {
    tier: 'upgrade',
    cost: '₹2,800+',
    title: 'Single-Burner Induction + Exhaust Hood',
    detail: 'Eliminate indoor NO2 and formaldehyde combustion spikes when outdoor smog prevents opening kitchen windows.',
  },
]);
