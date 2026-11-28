// Cek kecil untuk perhitungan indikator di data.js. Jalankan: npm test
const assert = require('node:assert');
const { rsi, goldenCross, buildStock, buildIhsg } = require('./data.js');

assert.strictEqual(rsi([1, 2, 3]), null, 'RSI butuh > 14 data');
assert.strictEqual(rsi(Array.from({ length: 20 }, (_, i) => i)), 100, 'naik terus = RSI 100');
assert.strictEqual(Math.round(rsi(Array.from({ length: 20 }, (_, i) => 20 - i))), 0, 'turun terus = RSI 0');

const down = Array.from({ length: 40 }, (_, i) => 100 - i);
assert.strictEqual(goldenCross(down), false, 'tren turun bukan golden cross');
assert.strictEqual(goldenCross([...down, 75, 85, 95, 105]), true, 'pembalikan tajam memotong EMA21');

const bars = Array.from({ length: 25 }, (_, i) => ({ t: i * 864e5, o: 100, h: 101, l: 99, c: 100, v: 1000 }));
bars.push({ t: 25 * 864e5, o: 100, h: 110, l: 100, c: 108, v: 3000 });
const s = buildStock({ ticker: 'TEST' }, { meta: { regularMarketPrice: 108, regularMarketVolume: 3000, regularMarketTime: 1 }, bars });
assert.strictEqual(s.volRatio, 3);
assert.strictEqual(s.breakout, true);
assert.strictEqual(s.signal, 'Breakout Resisten');
assert.strictEqual(Math.round(s.chgPct), 8);

const ds = buildIhsg({ meta: { chartPreviousClose: 99, regularMarketTime: 1 }, bars }, '1M');
assert.strictEqual(ds.high, 110);
assert.strictEqual(ds.low, 99);
assert.strictEqual(ds.series.length, ds.ma20.length);
console.log('selftest OK');
