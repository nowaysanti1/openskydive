'use strict';
// Tempo pela Open-Meteo: grátis, sem conta. Só recebe o nome da terra.
const { request } = require('../providers/http');
const SKY = [
  [[0], 'céu limpo', 'clear sky'], [[1], 'céu quase limpo', 'mostly clear'], [[2], 'algumas nuvens', 'some clouds'], [[3], 'céu nublado', 'overcast'], [[45, 48], 'nevoeiro', 'fog'],
  [[51, 53, 55, 56, 57], 'chuvisco', 'drizzle'], [[61, 63, 65, 66, 67], 'chuva', 'rain'], [[71, 73, 75, 77], 'neve', 'snow'], [[80, 81, 82], 'aguaceiros', 'showers'], [[85, 86], 'aguaceiros de neve', 'snow showers'], [[95, 96, 99], 'trovoada', 'thunderstorms'],
];
const sky = (code, en) => { const s = SKY.find(([c]) => c.includes(code)); return s ? s[en ? 2 : 1] : en ? 'unknown sky' : 'céu incerto'; };
const get = async (url) => (await request(url, { signal: AbortSignal.timeout(12_000) })).json();

async function weather(place, day = 0) {
  const name = String(place || '').trim().slice(0, 80);
  if (!name) return { error: true, code: 'noplace', text: 'Ask the user which town.' };
  const d = Math.max(0, Math.min(6, Math.trunc(Number(day)) || 0));
  const found = (await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=pt`)).results?.[0];
  if (!found) return { error: true, code: 'noplace', text: `No place called ${name} was found. Ask the user which town.` };
  const f = await get(`https://api.open-meteo.com/v1/forecast?latitude=${found.latitude}&longitude=${found.longitude}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`);
  const n = (v) => Math.round(v), D = f.daily, c = f.current, where = found.name;
  const rain = D.precipitation_probability_max[d] ?? 0;
  const text = `${where}, ${found.country || ''}. ${d ? '' : `Now ${n(c.temperature_2m)} °C, feels like ${n(c.apparent_temperature)} °C, ${sky(c.weather_code, true)}, wind ${n(c.wind_speed_10m)} km/h. `}`
    + D.time.map((t, i) => `${t}: ${sky(D.weather_code[i], true)}, ${n(D.temperature_2m_min[i])} to ${n(D.temperature_2m_max[i])} °C, rain chance ${D.precipitation_probability_max[i] ?? '?'}%`).join('; ');
  const say = {
    pt: d ? `${d === 1 ? 'Amanhã' : `Daqui a ${d} dias`}, em ${where}: ${sky(D.weather_code[d])}, entre ${n(D.temperature_2m_min[d])} e ${n(D.temperature_2m_max[d])} graus, com ${rain} por cento de probabilidade de chuva.`
      : `Em ${where} estão ${n(c.temperature_2m)} graus, com ${sky(c.weather_code)}. A máxima é de ${n(D.temperature_2m_max[0])}, com ${rain} por cento de probabilidade de chuva.`,
    en: d ? `${d === 1 ? 'Tomorrow' : `In ${d} days`} in ${where}: ${sky(D.weather_code[d], true)}, from ${n(D.temperature_2m_min[d])} to ${n(D.temperature_2m_max[d])} degrees, with a ${rain} percent chance of rain.`
      : `In ${where} it is ${n(c.temperature_2m)} degrees with ${sky(c.weather_code, true)}. The high is ${n(D.temperature_2m_max[0])}, with a ${rain} percent chance of rain.`,
  };
  return { text, say, label: where };
}
module.exports = { weather };
