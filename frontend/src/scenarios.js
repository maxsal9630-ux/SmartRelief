const SCENARIOS = {
  wildfire: { label: 'Wildfire', perHousehold: 2.0, radiusKm: 80, decayKm: 40 },
  blizzard: { label: 'Blizzard', perHousehold: 1.5, radiusKm: 60, decayKm: 30 },
  flood: { label: 'Flood', perHousehold: 2.5, radiusKm: 50, decayKm: 25 }
};

function demandMultiplier(distKm, { radiusKm, decayKm }) {
  if (distKm <= radiusKm) return 1.0;
  const x = (distKm - radiusKm) / Math.max(decayKm, 1);
  return Math.max(0, Math.exp(-0.5 * x));
}

export function computeTownDemand({ event, scenarioKey, households = 1000, severity = 1 }) {
  const cfg = SCENARIOS[scenarioKey];
  if (!cfg) return 0;
  const distKm = event ? (event._distKm ?? event.distKm ?? 0) : 0;
  const mult = event ? demandMultiplier(distKm, cfg) : 1.0;
  return Math.round(severity * cfg.perHousehold * households * mult);
}

export { SCENARIOS };
