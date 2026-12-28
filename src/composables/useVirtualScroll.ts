import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Ref } from 'vue';
import type { ImageInfo, GridRatio } from '../types';

/**
 * 瀑布流虚拟滚动。
 *
 * 思路：
 * 1. 每组的渲染高度是可以预计算的（网格行比例 / 单图宽高比都是确定值），
 *    因此无需真实渲染就能得到完整的 offset 表。
 * 2. 用绝对定位把每个可见组放到正确位置，其余组不渲染。
 * 3. 容器总高度由 offset 表直接给出，滚动条长度与内容一致。
 *
 * 这样不做任何 DOM 测量，也不影响 scrollManager 的
 * IntersectionObserver / scrollIntoView 逻辑（它们作用于已渲染的组）。
 */
export function useVirtualScroll(params: {
    /** 复用外部滚动容器（来自 useScrollManager），避免重复绑定 */
    viewerRef: Ref<HTMLElement | null>;
    images: () => ImageInfo[];
    groups: () => number[][];
    effectivePerPage: () => number;
    gridRatio: () => GridRatio;
    /** 容器可用宽度（px） */
    containerWidth: () => number;
    zoomMode: () => string;
    /** 可视区上下各多预留多少屏，用于吸收快速滚动 */
    overscanScreens?: number;
}) {
    const overscanScreens = params.overscanScreens ?? 1;
    const viewerRef = params.viewerRef;

    const scrollTop = ref(0);
    const viewportHeight = ref(0);

    // 单个图片的宽高比
    function ratioOf(imageIndex: number): number {
        const img = params.images()[imageIndex];
        if (img?.width && img?.height) return img.width / img.height;
        return 2 / 3;
    }

    function presetRatio(): number | null {
        const r = params.gridRatio();
        if (r === 'auto') return null;
        const [w, h] = r.split(':').map(Number);
        return w && h ? w / h : null;
    }

    /**
     * 每组的高度（px）。宽度取容器宽度，因此改窗口大小时会整体重算。
     */
    const groupHeights = computed<number[]>(() => {
        const groups = params.groups();
        const width = params.containerWidth() || 0;
        if (width <= 0) return groups.map(() => 0);

        const perPage = params.effectivePerPage();
        const zoom = params.zoomMode();
        const fixed = presetRatio();
        const vh = viewportHeight.value || 0;

        // ---- 网格模式：每组按 2 列分行，行高 = 行宽 / (L + R) ----
        if (perPage > 1) {
            return groups.map((group) => {
                let total = 0;
                for (let i = 0; i < group.length; i += 2) {
                    const leftIdx = group[i];
                    const rightIdx = group[i + 1];
                    const lr = fixed ?? ratioOf(leftIdx);

                    // 整页只有一张：居中显示，按自身比例定高
                    if (group.length === 1) {
                        total += width / lr;
                        continue;
                    }
                    // 末页不足：补位后与左图同比例
                    const rr = rightIdx !== undefined ? (fixed ?? ratioOf(rightIdx)) : lr;
                    total += width / (lr + rr);
                }
                return total;
            });
        }

        // ---- 单图模式 ----
        return groups.map((group) => {
            const idx = group[0];
            const ratio = ratioOf(idx);
            switch (zoom) {
                case 'fit-height':
                    // viewportHeight 尚未测量时先按比例估算，避免出现 0 高
                    return vh > 0 ? vh : width / ratio;
                case 'original': {
                    const img = params.images()[idx];
                    return img?.height ?? width / ratio;
                }
                default:
                    return width / ratio;
            }
        });
    });

    // 每组顶部的累计偏移
    const groupOffsets = computed<number[]>(() => {
        const heights = groupHeights.value;
        const offsets: number[] = new Array(heights.length);
        let sum = 0;
        for (let i = 0; i < heights.length; i++) {
            offsets[i] = sum;
            sum += heights[i];
        }
        return offsets;
    });

    const totalHeight = computed(() => {
        const h = groupHeights.value;
        let sum = 0;
        for (const v of h) sum += v;
        return sum;
    });

    // 可见窗口 [start, end]
    const visibleRange = computed<{ start: number; end: number }>(() => {
        const offsets = groupOffsets.value;
        const heights = groupHeights.value;
        const n = offsets.length;
        if (n === 0) return { start: 0, end: -1 };

        const pad = overscanScreens * (viewportHeight.value || 0);
        const top = scrollTop.value - pad;
        const bottom = scrollTop.value + viewportHeight.value + pad;

        // 二分找起始组
        let lo = 0;
        let hi = n - 1;
        let start = 0;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (offsets[mid] + heights[mid] < top) lo = mid + 1;
            else {
                start = mid;
                hi = mid - 1;
            }
        }

        // 向后扩展到覆盖底部
        let end = start;
        while (end < n - 1 && offsets[end] + heights[end] < bottom) end++;

        return { start: Math.max(0, start), end };
    });

    // 需要渲染的组索引
    const renderedIndices = computed<number[]>(() => {
        const { start, end } = visibleRange.value;
        const list: number[] = [];
        for (let i = start; i <= end; i++) list.push(i);
        return list;
    });

    // 按组索引取定位样式
    /**
     * 只负责定位，不设固定高度。
     *
     * 如果强制 height，预计算的任何微小误差都会变成可见留白
     * （例如缩放变化后宽度基准短暂不同步）。
     * 让内容按自身 aspect-ratio 撑开，配合微量误差也不影响观感。
     */
    function groupStyle(groupIndex: number): Record<string, string> {
        const offsets = groupOffsets.value;
        return {
            position: 'absolute',
            top: `${offsets[groupIndex] ?? 0}px`,
            left: '0',
            width: '100%',
        };
    }

    // 滚动监听（rAF 节流）
    let rafId: number | null = null;
    function onScroll() {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
            rafId = null;
            const el = viewerRef.value;
            if (!el) return;
            scrollTop.value = el.scrollTop;
            viewportHeight.value = el.clientHeight;
        });
    }

    function measureViewport() {
        const el = viewerRef.value;
        if (!el) return;
        scrollTop.value = el.scrollTop;
        viewportHeight.value = el.clientHeight;
    }

    let resizeObserver: ResizeObserver | null = null;
    onMounted(() => {
        const el = viewerRef.value;
        if (!el) return;
        measureViewport();
        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(measureViewport);
            resizeObserver.observe(el);
        }
    });

    onBeforeUnmount(() => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        resizeObserver?.disconnect();
    });

    /**
     * 滚动到指定组。目标组可能尚未渲染，因此先用预计算偏移直接设置 scrollTop。
     */
    function scrollToGroup(groupIndex: number) {
        const el = viewerRef.value;
        if (!el) return;
        const top = groupOffsets.value[groupIndex];
        if (top === undefined) return;
        el.scrollTop = top;
        scrollTop.value = top;
    }

    return {
        viewerRef,
        scrollTop,
        viewportHeight,
        groupHeights,
        groupOffsets,
        totalHeight,
        renderedIndices,
        visibleRange,
        groupStyle,
        onScroll,
        scrollToGroup,
        measureViewport,
    };
}
