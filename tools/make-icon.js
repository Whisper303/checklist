'use strict';
// 图标生成：从 assets/icon-src.png（透明底数码绘图，右下角可能带水印）
// 取最大 alpha 连通域（主体，天然排除独立水印）→ 裁成正方形留少量边距 → 预乘 alpha 面积平均降采样 → icon.ico
// 运行：node tools/make-icon.js
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const SRC = path.join(__dirname, '..', 'assets', 'icon-src.png');
const OUT = path.join(__dirname, '..', 'assets');
const SIZES = [256, 128, 64, 48, 32, 24, 16];

(async () => {
  const src = PNG.sync.read(fs.readFileSync(SRC));
  const { width: w, height: h, data } = src;

  // 1. 最大 alpha 连通域 = 主体（水印是独立小连通域，自动排除）
  const seen = new Uint8Array(w * h);
  let best = null;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || data[s * 4 + 3] <= 10) continue;
    let size = 0, minX = w, maxX = 0, minY = h, maxY = 0;
    const st = [s]; seen[s] = 1;
    while (st.length) {
      const i = st.pop(); size++;
      const x = i % w, y = (i / w) | 0;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > 0 && !seen[i - 1] && data[(i - 1) * 4 + 3] > 10) { seen[i - 1] = 1; st.push(i - 1); }
      if (x < w - 1 && !seen[i + 1] && data[(i + 1) * 4 + 3] > 10) { seen[i + 1] = 1; st.push(i + 1); }
      if (y > 0 && !seen[i - w] && data[(i - w) * 4 + 3] > 10) { seen[i - w] = 1; st.push(i - w); }
      if (y < h - 1 && !seen[i + w] && data[(i + w) * 4 + 3] > 10) { seen[i + w] = 1; st.push(i + w); }
    }
    if (!best || size > best.size) best = { size, minX, minY, maxX, maxY };
  }
  if (!best) throw new Error('未找到主体内容');

  const bw = best.maxX - best.minX + 1, bh = best.maxY - best.minY + 1;

  // 2. 裁成正方形（中心对齐主体，四周留 ~3% 边距）
  const margin = Math.round(Math.max(bw, bh) * 0.03);
  const side = Math.max(bw, bh) + margin * 2;
  const cx = Math.round((best.minX + best.maxX) / 2);
  const cy = Math.round((best.minY + best.maxY) / 2);
  const x0 = cx - Math.floor(side / 2), y0 = cy - Math.floor(side / 2);
  console.log('subject_bbox=' + [best.minX, best.minY, best.maxX, best.maxY].join(',') +
    ' size=' + bw + 'x' + bh + ' pixels=' + best.size);
  console.log('crop_square side=' + side + ' origin=' + x0 + ',' + y0);

  // 3. 主图（icon-clean.png）：裁出正方形原样保存
  const master = new PNG({ width: side, height: side });
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const sx = x0 + x, sy = y0 + y;
    const oi = (y * side + x) * 4;
    if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
      const i = (sy * w + sx) * 4;
      master.data[oi] = data[i]; master.data[oi + 1] = data[i + 1];
      master.data[oi + 2] = data[i + 2]; master.data[oi + 3] = data[i + 3];
    } else {
      master.data[oi] = 255; master.data[oi + 1] = 255; master.data[oi + 2] = 255; master.data[oi + 3] = 0;
    }
  }
  fs.writeFileSync(path.join(OUT, 'icon-clean.png'), PNG.sync.write(master));

  // 4. 预乘 alpha 的面积平均降采样（任意比例，保持边缘平滑）
  function downscale(outSize) {
    const out = new PNG({ width: outSize, height: outSize });
    const scale = side / outSize;
    for (let oy = 0; oy < outSize; oy++) {
      const sy0 = oy * scale, sy1 = sy0 + scale;
      const yStart = Math.floor(sy0), yEnd = Math.ceil(sy1) - 1;
      for (let ox = 0; ox < outSize; ox++) {
        const sx0 = ox * scale, sx1 = sx0 + scale;
        const xStart = Math.floor(sx0), xEnd = Math.ceil(sx1) - 1;
        let sr = 0, sg = 0, sb = 0, sa = 0, sw = 0;
        for (let y = yStart; y <= yEnd; y++) {
          const wy = Math.min(y + 1, sy1) - Math.max(y, sy0);
          if (wy <= 0) continue;
          for (let x = xStart; x <= xEnd; x++) {
            const wx = Math.min(x + 1, sx1) - Math.max(x, sx0);
            if (wx <= 0) continue;
            const wt = wx * wy;
            const i = (y * side + x) * 4;
            const a = master.data[i + 3] / 255;
            sr += master.data[i] * a * wt;
            sg += master.data[i + 1] * a * wt;
            sb += master.data[i + 2] * a * wt;
            sa += a * wt;
            sw += wt;
          }
        }
        const oi = (oy * outSize + ox) * 4;
        if (sa > 0) {
          out.data[oi] = Math.round(sr / sa);
          out.data[oi + 1] = Math.round(sg / sa);
          out.data[oi + 2] = Math.round(sb / sa);
          out.data[oi + 3] = Math.round((sa / sw) * 255);
        } else {
          out.data[oi] = 255; out.data[oi + 1] = 255; out.data[oi + 2] = 255; out.data[oi + 3] = 0;
        }
      }
    }
    return out;
  }

  const rendered = SIZES.map(s => downscale(s));
  const bufs = rendered.map(p => PNG.sync.write(p));

  // 5. 打包 ico
  const { default: pngToIco } = await import('png-to-ico');
  fs.writeFileSync(path.join(OUT, 'icon.ico'), await pngToIco(bufs));
  fs.writeFileSync(path.join(OUT, 'icon-256.png'), bufs[0]);

  // 6. 统计验证
  for (let k = 0; k < SIZES.length; k++) {
    const p = rendered[k], total = SIZES[k] * SIZES[k];
    let nz = 0;
    for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 10) nz++;
    console.log('size=' + SIZES[k] + ' content=' + (nz / total * 100).toFixed(1) + '%');
  }
  const p256 = rendered[0];
  const cornerA = [[2, 2], [253, 2], [2, 253], [253, 253]].map(([x, y]) => p256.data[(y * 256 + x) * 4 + 3]);
  console.log('p256_corner_alpha=' + cornerA.join(','));

  // 水印排除校验：裁剪区域是否与任何非主体 alpha 连通域重叠（粗略：检查右下角区域不存在 alpha 内容）
  let wmInside = 0;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const sx = x0 + x, sy = y0 + y;
    if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
    if (sy > best.maxY || sx > best.maxX) {
      const i = (sy * w + sx) * 4;
      if (data[i + 3] > 10) wmInside++;
    }
  }
  console.log('extra_alpha_outside_subject_in_crop=' + wmInside);
  console.log('ICON_OK');
})().catch(e => { console.error('ICON_FAIL', e); process.exit(1); });
