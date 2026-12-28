/**
 * UI 审计：程序化检测可读性/溢出等视觉缺陷。
 *
 * 用相对亮度计算对比度（WCAG 2.0），避免靠肉眼判断"看不清"。
 */

/** sRGB 通道转线性值 */
function linearize(c) {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function luminance([r, g, b]) {
    return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function contrastRatio(fg, bg) {
    const l1 = luminance(fg);
    const l2 = luminance(bg);
    const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * 在页面里注入审计工具，返回结构化结果。
 * @param {import('playwright-core').Page} page
 */
export async function audit(page) {
    return page.evaluate(() => {
        /** 解析 rgb()/rgba() */
        const parse = (s) => {
            const m = String(s).match(/rgba?\(([^)]+)\)/);
            if (!m) return null;
            const p = m[1].split(',').map((x) => parseFloat(x));
            return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
        };

        /**
         * 计算元素的实际背景色。
         * 半透明层（如玻璃风格的工具栏）不能跳过——必须与下层颜色
         * 逐层混合（alpha compositing），否则会误判成下层深色背景，
         * 得出"文字对比度只有 1.17"的假阳性。
         */
        const effectiveBg = (el) => {
            const layers = [];
            let cur = el;
            while (cur) {
                const c = parse(getComputedStyle(cur).backgroundColor);
                if (c && c.a > 0) {
                    layers.push(c);
                    // 完全不透明则停止向上累积
                    if (c.a >= 0.999) break;
                }
                cur = cur.parentElement;
            }
            // 从最底层开始，自下而上混合
            let base = { r: 255, g: 255, b: 255, a: 1 };
            for (let i = layers.length - 1; i >= 0; i--) {
                const top = layers[i];
                const a = top.a;
                base = {
                    r: top.r * a + base.r * (1 - a),
                    g: top.g * a + base.g * (1 - a),
                    b: top.b * a + base.b * (1 - a),
                    a: 1,
                };
            }
            return { r: Math.round(base.r), g: Math.round(base.g), b: Math.round(base.b), a: 1 };
        };

        const rectOf = (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
        };

        /** 溢出视口的元素（排除允许滚动的容器） */
        const viewport = { w: window.innerWidth, h: window.innerHeight };
        const clipped = [];
        for (const el of document.querySelectorAll(
            '.floating-toolbar, .floating-toolbar *, .panel-header, .sidebar-header, .error-panel',
        )) {
            const r = rectOf(el);
            if (r.w === 0 || r.h === 0) continue;
            if (r.x < -1 || r.right > viewport.w + 1) {
                clipped.push({
                    sel: el.className || el.tagName,
                    text: (el.textContent || '').trim().slice(0, 24),
                    x: Math.round(r.x),
                    right: Math.round(r.right),
                    viewportW: viewport.w,
                });
            }
        }

        /** 采集文本元素的前景/背景色 */
        const textSample = [];
        const sels = [
            '.app-title',
            '.select-folder-btn',
            '.node-content',
            '.node-content.is-active',
            '.progress-info',
            '.page-editor',
            '.toolbar-btn',
            '.zoom-value',
            '.setting-label',
            '.option-btn',
            '.panel-header',
            '.error-title',
        ];
        for (const sel of sels) {
            for (const el of document.querySelectorAll(sel)) {
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                const fg = parse(cs.color);
                const bg = effectiveBg(el);
                if (!fg || !bg) continue;
                textSample.push({
                    sel,
                    text: (el.textContent || '').trim().slice(0, 20),
                    fg: `rgb(${fg.r},${fg.g},${fg.b})`,
                    bg: `rgb(${bg.r},${bg.g},${bg.b})`,
                    _fg: [fg.r, fg.g, fg.b],
                    _bg: [bg.r, bg.g, bg.b],
                    fontSize: parseFloat(cs.fontSize),
                });
            }
        }

        /** 工具栏按钮是否因颜色而不可见 */
        const toolbarBtns = [...document.querySelectorAll('.floating-toolbar .toolbar-btn')].map((el) => {
            const cs = getComputedStyle(el);
            const fg = parse(cs.color);
            const tb = effectiveBg(el);
            return {
                title: el.getAttribute('title') || '',
                text: (el.textContent || '').trim(),
                color: cs.color,
                toolbarBg: `rgb(${tb.r},${tb.g},${tb.b})`,
                _fg: fg ? [fg.r, fg.g, fg.b] : null,
                _bg: [tb.r, tb.g, tb.b],
            };
        });

        return { textSample, toolbarBtns, clipped, viewport };
    });
}

/** 找出对比度不足的条目 */
export function lowContrast(audited, min = 3.0) {
    const out = [];
    for (const t of audited.textSample) {
        if (!t._fg || !t._bg) continue;
        const r = contrastRatio(t._fg, t._bg);
        if (r < min) out.push({ ...t, ratio: r.toFixed(2) });
    }
    for (const b of audited.toolbarBtns) {
        if (!b._fg) continue;
        const r = contrastRatio(b._fg, b._bg);
        if (r < min) out.push({ sel: 'toolbar-btn', ...b, ratio: r.toFixed(2) });
    }
    return out;
}
