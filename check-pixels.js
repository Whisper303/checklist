'use strict';
// 校验 smoke.png：四角应透明；比例约 2:1（长:宽=4:2）；底色淡黄；顶部一栏橙色
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const file = path.join(__dirname, 'smoke.png');
if (!fs.existsSync(file)) {
  console.error('PIXEL_CHECK_FAIL smoke.png 不存在');
  process.exit(1);
}

const png = PNG.sync.read(fs.readFileSync(file));
const { width, height } = png;
const at = (x, y) => {
  const i = (y * width + x) * 4;
  return [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]];
};
const near = (c, t, tol = 10) => Math.abs(c - t) <= tol;
const pick = (fx, fy) => at(Math.floor(width * fx), Math.floor(height * fy));

const corners = [[4, 4], [width - 5, 4], [4, height - 5], [width - 5, height - 5]];
const results = [];
for (const [x, y] of corners) {
  results.push([`角(${x},${y})透明`, at(x, y)[3] < 25]);
}
results.push(['比例约 2:1（长:宽=4:2）', Math.abs(width / height - 2) <= 0.15]);
// 左侧留白处（列表内边距）应为淡黄底色 #FAF3DC
const bg = pick(0.035, 0.5);
results.push(['底色淡黄 #FAF3DC', near(bg[0], 0xFA) && near(bg[1], 0xF3) && near(bg[2], 0xDC) && bg[3] > 240]);
// 顶栏中部应为橙色 #DCA75E
const bar = pick(0.5, 0.09);
results.push(['顶栏橙色 #DCA75E', near(bar[0], 0xDC, 12) && near(bar[1], 0xA7, 12) && near(bar[2], 0x5E, 12) && bar[3] > 240]);
results.push(['尺寸合理', width > 400 && height > 250]);

console.log('PIXEL_RESULTS ' + JSON.stringify(results));
const ok = results.every(r => r[1]);
if (!ok) process.exit(1);
console.log('PIXEL_CHECK_OK');
