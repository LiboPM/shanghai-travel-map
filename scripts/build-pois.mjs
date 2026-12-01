// 将 pois.source.json（WGS-84，来自 OpenStreetMap 并经人工核对）转换为 GCJ-02，输出到 src/data/pois.json。
// 高德瓦片使用 GCJ-02 坐标系，页面运行时直接使用转换后的坐标，无需再做任何偏移。
// 运行：npm run build:pois
import { readFileSync, writeFileSync } from 'node:fs';
import { wgs84ToGcj02 } from '../src/geo.js';

const src = JSON.parse(readFileSync(new URL('./pois.source.json', import.meta.url), 'utf8'));
const out = src.map(({ lat, lng, ...rest }) => {
  const [gLng, gLat] = wgs84ToGcj02(lng, lat);
  return { ...rest, lat: +gLat.toFixed(6), lng: +gLng.toFixed(6) };
});
writeFileSync(new URL('../src/data/pois.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`已生成 ${out.length} 个景点（GCJ-02）`);
