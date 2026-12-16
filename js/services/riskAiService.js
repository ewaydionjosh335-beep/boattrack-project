// js/services/riskAiService.js
// FUTURE: real AI call must be made from backend; API key never in frontend.
export const riskRules = {
  notAdvisable: { windGust: 50, windSpeed: 40, thunderstormMin: 95, thunderstormMax: 99, rainProbWithWind: 80, windWithRain: 30 },
  caution: { loadPct: 85, paxPct: 90, wind: 25, gust: 35, rainProb: 50, visibilityKm: 2 }
};

export const riskAiService = {
  classify({ forecast = {}, totals = {} }) {
    // forecast: {wind_speed_kmh, wind_gust_kmh, precipitation_probability, weather_code, visibility_m, is_offline, source}
    // totals: {total_load_kg, max_load_kg, passenger_count, passenger_capacity}
    const r = riskRules;
    const reasons = [];
    let classification = 'Safe';

    const maxLoadKg = Number(totals.max_load_kg) || 0;
    const totalLoadKg = Number(totals.total_load_kg) || 0;
    const paxCap = Number(totals.passenger_capacity) || 0;
    const paxCount = Number(totals.passenger_count) || 0;

    const hasValidMaxLoad = maxLoadKg > 0;
    const hasValidPaxCap = paxCap > 0;
    const loadPct = hasValidMaxLoad ? (totalLoadKg / maxLoadKg * 100) : 0;
    const paxPct = hasValidPaxCap ? (paxCount / paxCap * 100) : 0;

    const weatherUnavailable = Boolean(
      forecast?.is_offline ||
      forecast?.source === 'Weather Unavailable' ||
      forecast?.source === 'Offline sample'
    );

    const windSpeed = forecast?.wind_speed_kmh !== null && forecast?.wind_speed_kmh !== undefined
      ? Number(forecast.wind_speed_kmh) : NaN;
    const windGust = forecast?.wind_gust_kmh !== null && forecast?.wind_gust_kmh !== undefined
      ? Number(forecast.wind_gust_kmh) : NaN;
    const rainProb = forecast?.precipitation_probability !== null && forecast?.precipitation_probability !== undefined
      ? Number(forecast.precipitation_probability) : NaN;
    const weatherCode = forecast?.weather_code !== null && forecast?.weather_code !== undefined
      ? Number(forecast.weather_code) : NaN;

    const visibilityRaw = forecast?.visibility_m;
    const visibilityM = (visibilityRaw === undefined || visibilityRaw === null || visibilityRaw === '')
      ? 10000
      : Number(visibilityRaw);
    const lowVisibility = Number.isFinite(visibilityM) && visibilityM < r.caution.visibilityKm * 1000;

    const loadExceeded = hasValidMaxLoad && totalLoadKg > maxLoadKg;
    const paxExceeded = hasValidPaxCap && paxCount > paxCap;
    const highGust = Number.isFinite(windGust) && windGust >= r.notAdvisable.windGust;
    const highWind = Number.isFinite(windSpeed) && windSpeed >= r.notAdvisable.windSpeed;
    const thunderstorm = Number.isFinite(weatherCode) && weatherCode >= r.notAdvisable.thunderstormMin && weatherCode <= r.notAdvisable.thunderstormMax;
    const heavyRainWind = Number.isFinite(rainProb) && Number.isFinite(windSpeed) &&
      rainProb >= r.notAdvisable.rainProbWithWind && windSpeed >= r.notAdvisable.windWithRain;

    const notAdv = loadExceeded || paxExceeded || highGust || highWind || thunderstorm || heavyRainWind;

    if (notAdv) {
      classification = 'Not Advisable';
      if (loadExceeded) reasons.push('total load exceeds maximum load');
      if (paxExceeded) reasons.push('passengers exceed capacity');
      if (highGust) reasons.push('wind gusts are high');
      if (highWind) reasons.push('wind speed is high');
      if (thunderstorm) reasons.push('thunderstorm conditions');
      if (heavyRainWind) reasons.push('heavy rain with strong wind');
      if (weatherUnavailable) reasons.push('live weather feed unavailable');
    } else {
      const highLoadPct = hasValidMaxLoad && loadPct >= r.caution.loadPct;
      const highPaxPct = hasValidPaxCap && paxPct >= r.caution.paxPct;
      const modWind = Number.isFinite(windSpeed) && windSpeed >= r.caution.wind;
      const elevGust = Number.isFinite(windGust) && windGust >= r.caution.gust;
      const rainLikely = Number.isFinite(rainProb) && rainProb >= r.caution.rainProb;

      const caution = weatherUnavailable || highLoadPct || highPaxPct || modWind || elevGust || rainLikely || lowVisibility;
      if (caution) {
        classification = 'Caution';
        if (weatherUnavailable) reasons.push('live weather feed unavailable — manual Coast Guard verification required');
        if (highLoadPct) reasons.push(`load is at least ${r.caution.loadPct}% of maximum`);
        if (highPaxPct) reasons.push('passengers near capacity');
        if (modWind) reasons.push('moderate wind');
        if (elevGust) reasons.push('wind gusts elevated');
        if (rainLikely) reasons.push('rain likely');
        if (lowVisibility) reasons.push('low visibility');
      } else {
        reasons.push('conditions within safe limits');
      }
    }
    const explanation = `Based on the forecast and aggregate load totals, the trip is classified as ${classification}. Factors: ${reasons.join(', ')}. This result is advisory and does not replace the decision of the Port Manager or Coast Guard personnel.`;
    return { classification, explanation, source: 'Rule-based Assessment' };
  }
};