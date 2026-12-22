// Simulation ciel/meteo : node tools/test-sky.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const scope = {};
new Function("window", "document", fs.readFileSync(new URL("../js/neuroquest-sky.js", import.meta.url), "utf8"))(scope, undefined);
const { sunState, moonPhase, weatherState, skyPalette } = scope.NeuroQuestSky;

// Soleil : haut a midi, absent a minuit, jours plus longs en ete, progression croissante.
assert.ok(sunState(new Date(2026, 5, 21, 12)).elevation > 0.85);
assert.ok(sunState(new Date(2026, 5, 21, 0)).elevation < 0);
const dayLength = month => Array.from({ length: 96 }, (_, i) => sunState(new Date(2026, month, 21, 0, i * 15)).isDay).filter(Boolean).length / 4;
assert.ok(dayLength(5) > 15 && dayLength(11) < 9.5, `durees du jour ${dayLength(5)} / ${dayLength(11)}`);
assert.ok(sunState(new Date(2026, 2, 21, 9)).progress < sunState(new Date(2026, 2, 21, 15)).progress);

// Lune : pleine lune du 3 janvier 2026, nouvelle lune du 18 janvier 2026 (a un jour pres).
assert.ok(Math.abs(moonPhase(new Date(Date.UTC(2026, 0, 3, 10))) - 0.5) < 0.04);
const newMoon = moonPhase(new Date(Date.UTC(2026, 0, 18, 20)));
assert.ok(Math.min(newMoon, 1 - newMoon) < 0.04);

// Meteo sur un an : bornee, continue, coherente, variee.
const step = 10 * 60000, start = new Date(2026, 0, 1).getTime();
let previous = null, wet = 0, storms = 0, snow = 0, clear = 0, count = 0;
for (let t = start; t < start + 365 * 86400000; t += step) {
  const w = weatherState(new Date(t));
  for (const [key, value] of Object.entries(w)) {
    assert.ok(Number.isFinite(value), key);
    if (!["temperature", "wind"].includes(key)) assert.ok(value >= 0 && value <= 1, `${key}=${value}`);
  }
  if (w.rain + w.snow > 0.1) assert.ok(w.cover > 0.7, "precipitation sans nuages");
  if (w.snow > 0.1) assert.ok(w.temperature < 2, "neige par temps doux");
  if (w.storm > 0.1) assert.ok(w.rain > 0.3, "orage sans pluie");
  if (previous) assert.ok(Math.abs(w.cover - previous.cover) < 0.3, "saut de couverture nuageuse");
  previous = w;
  count++; wet += w.rain > 0.1; snow += w.snow > 0.1; storms += w.storm > 0.1; clear += w.cover < 0.4;
}
const share = n => n / count;
assert.ok(share(wet + snow) > 0.05 && share(wet + snow) < 0.35, `precipitations ${share(wet + snow)}`);
assert.ok(snow > 0 && storms > 0 && share(clear) > 0.15, "meteo trop uniforme");
assert.deepEqual(weatherState(new Date(start)), weatherState(new Date(start)));

// Lumiere : midi plus clair que minuit, couchant plus rouge que bleu.
const calm = { cover: 0.2, storm: 0 }, at = h => skyPalette(sunState(new Date(2026, 2, 21, h)), calm, [1, 1, 1]);
assert.ok(at(12).light[1] > at(0).light[1] * 2);
assert.ok(at(18).key[0] > at(18).key[2] * 1.5);

console.log(`Ciel OK : precipitations ${(share(wet + snow) * 100).toFixed(0)} %, neige ${(share(snow) * 100).toFixed(1)} %, orages ${(share(storms) * 100).toFixed(1)} %, temps clair ${(share(clear) * 100).toFixed(0)} %.`);
