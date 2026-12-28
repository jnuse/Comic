import zlib from 'zlib';

/**
 * 极简 PNG 编码器：生成带内容的图片，用于截图观察真实视觉效果。
 * （mock 后端若返回 1x1 透明像素，界面会是一片空白，看不出布局问题）
 */

function crc32(buf) {
    let c;
    const table = [];
    for (let n = 0; n < 256; n++) {
        c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const typeBuf = Buffer.from(type, 'ascii');
    const body = Buffer.concat([typeBuf, data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
}

/**
 * 生成一张 PNG。
 * @param {number} w 宽
 * @param {number} h 高
 * @param {(x:number,y:number)=>[number,number,number]} colorAt 像素颜色
 */
export function makePng(w, h, colorAt) {
    const raw = Buffer.alloc((w * 3 + 1) * h);
    let p = 0;
    for (let y = 0; y < h; y++) {
        raw[p++] = 0; // filter: none
        for (let x = 0; x < w; x++) {
            const [r, g, b] = colorAt(x, y);
            raw[p++] = r;
            raw[p++] = g;
            raw[p++] = b;
        }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // color type: RGB
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** 漫画页：白底 + 边框 + 页码大数字感的色块 */
export function comicPagePng(w, h, index, hue = 210) {
    return makePng(w, h, (x, y) => {
        // 页面留白边
        const m = 8;
        if (x < m || y < m || x > w - m || y > h - m) return [200, 200, 205];
        // 顶部分隔色带
        if (y < h * 0.18) {
            const t = y / (h * 0.18);
            return [
                Math.round(60 + 40 * t + (hue % 60)),
                Math.round(90 + 30 * t),
                Math.round(150 + 40 * t),
            ];
        }
        // 中间画一个对角条纹区，方便判断图片是否被裁切/拉伸
        if ((x + y) % 60 < 6) return [180, 190, 210];
        // 页码角标
        const bx = w - 60;
        const by = h - 60;
        if (x > bx && y > by) return [220, 80, 80];
        void index;
        return [250, 250, 252];
    });
}
