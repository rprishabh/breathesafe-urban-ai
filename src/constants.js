import { deepFreeze } from './simulator-catalog.js';

export {
  BUDGET_TIERS,
  deepFreeze,
  HOME_AIR_DEFENSES,
  INDOOR_HACKS_CATALOG,
  SIMULATOR_CHOICES,
  SUPPORTED_LANGUAGES,
} from './simulator-catalog.js';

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
  {
    id: 'delhi',
    name: 'Delhi',
    country: 'India',
    admin1: 'NCT',
    latitude: 28.6139,
    longitude: 77.209,
  },
  {
    id: 'bhopal',
    name: 'Bhopal',
    country: 'India',
    admin1: 'Madhya Pradesh',
    latitude: 23.2599,
    longitude: 77.4126,
  },
  {
    id: 'gurugram',
    name: 'Gurugram',
    country: 'India',
    admin1: 'Haryana',
    latitude: 28.4595,
    longitude: 77.0266,
  },
  {
    id: 'kolkata',
    name: 'Kolkata',
    country: 'India',
    admin1: 'West Bengal',
    latitude: 22.5726,
    longitude: 88.3639,
  },
  {
    id: 'mumbai',
    name: 'Mumbai',
    country: 'India',
    admin1: 'Maharashtra',
    latitude: 19.076,
    longitude: 72.8777,
  },
  {
    id: 'bengaluru',
    name: 'Bengaluru',
    country: 'India',
    admin1: 'Karnataka',
    latitude: 12.9716,
    longitude: 77.5946,
  },
  {
    id: 'lahore',
    name: 'Lahore',
    country: 'Pakistan',
    admin1: 'Punjab',
    latitude: 31.5204,
    longitude: 74.3587,
  },
  {
    id: 'beijing',
    name: 'Beijing',
    country: 'China',
    admin1: 'Beijing',
    latitude: 39.9042,
    longitude: 116.4074,
  },
]);

export const US_AQI_PM25_BREAKPOINTS = deepFreeze([
  { cLow: 0, cHigh: 9.0, iLow: 0, iHigh: 50 },
  { cLow: 9.1, cHigh: 35.4, iLow: 51, iHigh: 100 },
  { cLow: 35.5, cHigh: 55.4, iLow: 101, iHigh: 150 },
  { cLow: 55.5, cHigh: 125.4, iLow: 151, iHigh: 200 },
  { cLow: 125.5, cHigh: 225.4, iLow: 201, iHigh: 300 },
  { cLow: 225.5, cHigh: 325.4, iLow: 301, iHigh: 500 },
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
  {
    max: 50,
    key: 'good',
    label: 'Good',
    advice: 'Safe for outdoor play and standard cross-ventilation.',
  },
  {
    max: 100,
    key: 'moderate',
    label: 'Moderate',
    advice: 'Sensitive individuals should limit prolonged roadside exertion.',
  },
  {
    max: 150,
    key: 'sensitive',
    label: 'Unhealthy for Sensitive',
    advice: 'Children, elderly, and asthma patients should stay indoors during peak haze.',
  },
  {
    max: 200,
    key: 'unhealthy',
    label: 'Unhealthy',
    advice: 'Shift exercise indoors and ventilate strictly during peak dispersion hours.',
  },
  {
    max: 300,
    key: 'very-unhealthy',
    label: 'Very Unhealthy',
    advice: 'Seal window drafts, run filtration, and require N95 masks outdoors.',
  },
  {
    max: 500,
    key: 'hazardous',
    label: 'Severe / Hazardous',
    advice:
      'Emergency winter smog protocol: zero outdoor exertion and continuous indoor filtration.',
  },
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
});

export const VULNERABILITY_GROUPS = deepFreeze({
  children: {
    id: 'children',
    label: 'Children (<12)',
    note: 'Developing lungs inhale more air per kg body weight.',
  },
  elderly: {
    id: 'elderly',
    label: 'Elderly (65+)',
    note: 'Higher cardiovascular and bronchial inflammation risk from PM2.5.',
  },
  asthma: {
    id: 'asthma',
    label: 'Asthma / Respiratory',
    note: 'NO2 and fine PM2.5 trigger acute airway constriction.',
  },
  pregnant: {
    id: 'pregnant',
    label: 'Pregnant',
    note: 'Ultrafine particulates cross placental barriers; keep indoor PM2.5 low.',
  },
  commuter: {
    id: 'commuter',
    label: 'Daily Outdoor Commuter',
    note: 'Peak exposure occurs within 5m of motorized traffic corridors.',
  },
});

export const COMMUTE_MODES = deepFreeze({
  solo_car: {
    id: 'solo_car',
    label: 'Solo Car',
    co2KgPerKm: 0.192,
    pm25MgPerKm: 28,
    exposureFactor: 1.15,
  },
  two_wheeler: {
    id: 'two_wheeler',
    label: 'Two-Wheeler',
    co2KgPerKm: 0.085,
    pm25MgPerKm: 22,
    exposureFactor: 1.35,
  },
  metro_bus: {
    id: 'metro_bus',
    label: 'Metro / Bus',
    co2KgPerKm: 0.035,
    pm25MgPerKm: 4,
    exposureFactor: 0.68,
  },
  walk_cycle: {
    id: 'walk_cycle',
    label: 'Walk / Cycle',
    co2KgPerKm: 0,
    pm25MgPerKm: 0,
    exposureFactor: 1.25,
  },
});

export const COOKING_SOURCES = deepFreeze({
  induction: {
    id: 'induction',
    label: 'Induction / Electric',
    indoorPmDelta: 3,
    indoorNo2Delta: 2,
  },
  lpg_exhaust: {
    id: 'lpg_exhaust',
    label: 'LPG + Exhaust Fan',
    indoorPmDelta: 12,
    indoorNo2Delta: 18,
  },
  lpg_no_exhaust: {
    id: 'lpg_no_exhaust',
    label: 'LPG Without Exhaust',
    indoorPmDelta: 32,
    indoorNo2Delta: 48,
  },
  solid_incense: {
    id: 'solid_incense',
    label: 'Solid Fuel / Frequent Incense',
    indoorPmDelta: 55,
    indoorNo2Delta: 35,
  },
});
