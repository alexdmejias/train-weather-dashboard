// Realistic fake data so the dashboard can be designed offline (?mock or
// ?scenario=rain). Same scenarios as sources/mock.py: normal, evening, rain,
// night, snow, alerts. Weather goes through the real Open-Meteo parser.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const time = TWD.time;

  const STEINWAY = 'Steinway St', BROADWAY = 'Broadway';
  const TO_CITY = [
    ['N', 'Coney Island-Stillwell Av', 2, BROADWAY, 'S'],
    ['R', 'Bay Ridge-95 St', 4, STEINWAY, 'S'],
    ['W', 'Whitehall St-South Ferry', 6, BROADWAY, 'S'],
    ['M', 'Middle Village-Metropolitan Av', 8, STEINWAY, 'S'],
    ['N', 'Coney Island-Stillwell Av', 11, BROADWAY, 'S'],
    ['R', 'Bay Ridge-95 St', 13, STEINWAY, 'S'],
    ['W', 'Whitehall St-South Ferry', 16, BROADWAY, 'S'],
    ['M', 'Middle Village-Metropolitan Av', 18, STEINWAY, 'S'],
  ];
  const TO_QUEENS = [
    ['W', 'Astoria-Ditmars Blvd', 3, BROADWAY, 'N'],
    ['M', 'Forest Hills-71 Av', 5, STEINWAY, 'N'],
    ['N', 'Astoria-Ditmars Blvd', 9, BROADWAY, 'N'],
    ['R', 'Forest Hills-71 Av', 12, STEINWAY, 'N'],
    ['W', 'Astoria-Ditmars Blvd', 15, BROADWAY, 'N'],
  ];
  const TRAINS = {
    normal: TO_CITY.concat(TO_QUEENS),
    evening: [
      ['W', 'Whitehall St-South Ferry', 0, BROADWAY, 'S'],
      ['R', 'Bay Ridge-95 St', 4, STEINWAY, 'S'],
      ['N', 'Coney Island-Stillwell Av', 7, BROADWAY, 'S'],
      ['N', 'Astoria-Ditmars Blvd', 1, BROADWAY, 'N'],
      ['R', 'Forest Hills-71 Av', 3, STEINWAY, 'N'],
      ['W', 'Astoria-Ditmars Blvd', 6, BROADWAY, 'N'],
    ],
    night: [
      ['N', 'Coney Island-Stillwell Av', 6, BROADWAY, 'S'],
      ['R', 'Bay Ridge-95 St', 9, STEINWAY, 'S'],
      ['E', 'Jamaica Center-Parsons/Archer', 4, STEINWAY, 'N'],
      ['N', 'Astoria-Ditmars Blvd', 15, BROADWAY, 'N'],
    ],
  };
  TRAINS.rain = TRAINS.alerts = TRAINS.normal;
  TRAINS.snow = TRAINS.evening;

  // [base temp °F, daytime code, night code, rain hours from now]
  const WEATHER = {
    normal: [54, 2, 1, []],
    evening: [61, 1, 0, []],
    rain: [49, 3, 3, [2, 3, 4, 5]],
    alerts: [49, 61, 61, [0, 1, 2, 3, 4]],
    night: [43, 0, 0, []],
    snow: [28, 73, 71, []],
  };

  function trains(now, scenario) {
    const routes = TWD.SUBWAY.routes;
    return (TRAINS[scenario] || TRAINS.normal).map(([route, dest, mins, station, direction]) => ({
      line: route, destination: dest, departAt: now + (mins * 60 + 20) * 1000, delayMin: null, platform: null,
      cancelled: false, color: (routes[route] || {}).color || null, express: false, station, direction,
    }));
  }

  function weather(now, scenario) {
    const [base, dayCode, nightCode, rain] = WEATHER[scenario] || WEATHER.normal;
    const p = time.parts(now);
    // offset of the display zone right now, so times read like Open-Meteo's local times
    const offset = (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(now / 1000) * 1000) / 1000;
    const start = now - (p.minute * 60 + p.second) * 1000;
    const local = ms => {
      const q = time.parts(ms);
      return `${q.year}-${time.pad(q.month)}-${time.pad(q.day)}T${time.pad(q.hour)}:${time.pad(q.minute)}`;
    };
    const hourOf = ms => time.parts(ms).hour;
    const tempAt = ms => base + 8 * Math.sin((hourOf(ms) - 9) / 24 * 2 * Math.PI);
    const isDay = ms => hourOf(ms) >= 7 && hourOf(ms) < 18;
    const hours = Array.from({ length: 30 }, (_, h) => start + h * 3600000);
    const hourly = {
      time: hours.map(local),
      temperature_2m: hours.map(h => Math.round(tempAt(h) * 10) / 10),
      weather_code: hours.map((h, i) => (rain.includes(i) ? 61 : isDay(h) ? dayCode : nightCode)),
      precipitation_probability: hours.map((h, i) => (rain.includes(i) ? 80 : rain.includes(i - 1) ? 35 : 5)),
      is_day: hours.map(h => (isDay(h) ? 1 : 0)),
    };
    const day = d => time.dayKey(now + d * 86400000);
    const weekCodes = scenario !== 'snow' ? [dayCode, 61, 3, 0, 1, 80, 2] : [73, 71, 3, 0, 1, 75, 2];
    const shift = [0, -4, -2, 3, 5, 1, -1];
    const wet = rain.length > 0;
    const daily = {
      time: shift.map((_, d) => day(d)),
      weather_code: weekCodes,
      temperature_2m_max: shift.map(s => base + 8 + s),
      temperature_2m_min: shift.map((s, d) => base - 8 + s - (d % 3)),
      precipitation_probability_max: [wet ? 80 : 10, 70, 25, 0, 5, 60, 15],
      uv_index_max: [wet ? 2.1 : 4.6, 1.8, 3.9, 5.2, 4.4, 2.0, 3.5],
      sunrise: shift.map((_, d) => `${day(d)}T06:${time.pad(31 + d)}`),
      sunset: shift.map((_, d) => `${day(d)}T16:${time.pad(38 - d)}`),
    };
    const t = tempAt(now);
    return TWD.sources.parseWeather({
      utc_offset_seconds: offset,
      current_units: { wind_speed_10m: 'mph' },
      current: {
        temperature_2m: Math.round(t * 10) / 10, apparent_temperature: Math.round((t - 3) * 10) / 10,
        weather_code: hourly.weather_code[0], is_day: isDay(now) ? 1 : 0, wind_speed_10m: 9,
        wind_direction_10m: 225, relative_humidity_2m: wet ? 88 : 61,
      },
      hourly, daily,
    }, now);
  }

  function subwayAlerts(now, scenario) {
    if (scenario !== 'alerts') return [];
    return [
      {
        source: 'subway', level: 'warning', routes: ['N', 'W'], starts: null, ends: null,
        title: '[N] and [W] trains are running with delays in both directions while we address a signal ' +
          'problem at 39 Av-Dutch Kills.',
        body: 'Expect longer waits. For service to Manhattan, consider the [M] or [R] at Steinway St.',
      },
      {
        source: 'subway', level: 'info', routes: ['R'],
        title: 'Manhattan-bound [R] trains skip 65 St, Northern Blvd and 46 St.',
        body: 'Track maintenance. For service to these stations, take the [R] to Steinway St and transfer to a ' +
          'Forest Hills-bound [R].',
        starts: time.at(now, 10, 0) > now ? time.at(now, 10, 0) : now + 2 * 3600000,
        ends: Math.max(time.at(now, 15, 0), now + 5 * 3600000),
      },
    ];
  }

  function weatherAlerts(now, scenario) {
    if (scenario !== 'alerts') return [];
    return [{
      source: 'weather', level: 'warning', title: 'Flood Advisory', routes: [],
      body: 'Minor flooding of low-lying and poor drainage areas expected. Rainfall rates of 1 inch per hour ' +
        "possible. Turn around, don't drown when encountering flooded roads.",
      starts: now - 3600000, ends: now + 3 * 3600000,
    }];
  }

  TWD.mock = { SCENARIOS: Object.keys(WEATHER), trains, weather, subwayAlerts, weatherAlerts };
})(typeof window !== 'undefined' ? window : globalThis);
