#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POV_DIR = path.join(ROOT, 'assets', 'pov');
const OUT_FILE = path.join(ROOT, 'src', 'data', 'video-manifest.js');

const EXPECTED = {
  'r1-pick': 'r1-pick.mp4',
  'r1-corridor': 'r1-corridor.mp4',
  'r1-place': 'r1-place.mp4',
  'r2-sort': 'r2-sort.mp4'
};

const manifest = {};
for (const [key, filename] of Object.entries(EXPECTED)) {
  const full = path.join(POV_DIR, filename);
  manifest[key] = fs.existsSync(full) ? `assets/pov/${filename}` : null;
}

const content = `// 由 scripts/scan-videos.mjs 自动生成：检测 assets/pov/ 中已到位的 MP4 视频（无视频时自动回退静态首帧）
export const VIDEO_MANIFEST = ${JSON.stringify(manifest, null, 2)};
`;

fs.writeFileSync(OUT_FILE, content, 'utf8');
console.log('已更新视频清单:', manifest);
