import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, parseForecast } from '../weather.js';

test('WMO codes map to four kinds', () => {
  assert.deepEqual([0, 1, 2, 3, 45, 51, 61, 80, 95, 71, 75, 85].map(kindOf),
    ['sun', 'sun', 'cloud', 'cloud', 'cloud', 'rain', 'rain', 'rain', 'rain', 'snow', 'snow', 'snow']);
});

test('parseForecast builds day + slot kinds, ties go to the worse kind', () => {
  const hours = [];
  const codes = [];
  for (let h = 0; h < 24; h++) {
    hours.push(`2026-12-28T${String(h).padStart(2, '0')}:00`);
    codes.push(h < 12 ? 0 : h < 17 ? (h % 2 ? 61 : 3) : 73); // sunny morning, mixed afternoon, snowy evening
  }
  const w = parseForecast({ daily: { time: ['2026-12-28'], weather_code: [61] }, hourly: { time: hours, weather_code: codes } });
  assert.deepEqual([w['2026-12-28'].day, w['2026-12-28'].morning, w['2026-12-28'].afternoon, w['2026-12-28'].evening, w['2026-12-28'].breakfast], ['rain', 'sun', 'rain', 'snow', 'sun']);
  const tie = parseForecast({ hourly: { time: ['2026-12-29T08:00', '2026-12-29T09:00'], weather_code: [0, 61] } });
  assert.equal(tie['2026-12-29'].morning, 'rain');
});

test('parseForecast tolerates junk', () => {
  assert.deepEqual(parseForecast(null), {});
  assert.deepEqual(parseForecast({ error: true }), {});
});
