import { ref, nextTick, toValue } from 'vue';
import type { MaybeRefOrGetter } from 'vue';
import { useDebounceFn } from '@vueuse/core';
import { useProgressStore } from '../stores';

export function useScrollManager(comicPath: MaybeRefOrGetter<string>) {
    const progressStore = useProgressStore();

    const viewerRef = ref<HTMLElement | null>(null);
    const imageRefs = new Map<number, HTMLElement>();
    const currentImageIndex = ref(0);
    // 普通变量：滚动时每帧写入，不需要响应式（无任何模板/计算属性读取它）
    let scrollPosition = 0;
    /**
     * 最近一次滚动时记录的语义锚点（哪张图 + 页内比例）。
     * ResizeObserver 回调触发时布局已经重排完毕，此时再读 DOM 得到的是
     * 新坐标、而 scrollTop 还是旧值，算出来的锚点是错的。
     * 因此必须在滚动当刻就记录，布局变化时直接取用。
     */
    let lastAnchor: { index: number; ratio: number } | null = null;
    const isZooming = ref(false);

    // IntersectionObserver：避免每次滚动全量 getBoundingClientRect
    let observer: IntersectionObserver | null = null;
    const visibleRatios = new Map<number, number>();

    function ensureObserver() {
        if (observer || typeof IntersectionObserver === 'undefined') return;
        // root 必须是实际的滚动容器；容器未挂载时先不创建，
        // 否则 root: null 会退化为视口，导致判定错误。
        if (!viewerRef.value) return;
        observer = new IntersectionObserver(
            (entries) => {
                if (isZooming.value) return;
                for (const entry of entries) {
                    const index = Number((entry.target as HTMLElement).dataset.index);
                    if (Number.isNaN(index)) continue;
                    if (entry.isIntersecting) {
                        visibleRatios.set(index, entry.intersectionRatio);
                    } else {
                        // 完全离开视口，清除以免陈旧比例干扰判定
                        visibleRatios.delete(index);
                    }
                }
                pickMostVisible();
            },
            { root: viewerRef.value, threshold: [0, 0.25, 0.5, 0.75, 1] },
        );
    }

    // 容器挂载后调用，重建 observer 并重新观察所有已注册图片
    function refreshObserver() {
        observer?.disconnect();
        observer = null;
        if (imageRefs.size === 0) return;
        ensureObserver();
        if (!observer) return;
        imageRefs.forEach((el) => observer?.observe(el));
    }

    // 选可见比例最高的图片作为当前页
    function pickMostVisible(): number | null {
        let bestIndex = -1;
        let bestRatio = 0;
        visibleRatios.forEach((ratio, index) => {
            if (ratio > bestRatio) {
                bestRatio = ratio;
                bestIndex = index;
            }
        });
        if (bestIndex >= 0 && bestIndex !== currentImageIndex.value) {
            currentImageIndex.value = bestIndex;
            return bestIndex;
        }
        return null;
    }

    // 设置图片引用
    function setImageRef(index: number, el: HTMLElement | null) {
        const prev = imageRefs.get(index);
        if (prev && observer) observer.unobserve(prev);

        if (el) {
            imageRefs.set(index, el);
            ensureObserver();
            observer?.observe(el);
        } else {
            imageRefs.delete(index);
            visibleRatios.delete(index);
        }
    }

    // 取当前漫画路径（每次调用时读取，避免捕获旧值）
    function currentComicPath(): string {
        return toValue(comicPath);
    }

    // 计算某个图片在滚动容器内的顶部位置与高度
    function measureImage(index: number): { top: number; height: number } | null {
        const container = viewerRef.value;
        const el = imageRefs.get(index);
        if (!container || !el) return null;
        const containerRect = container.getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        return {
            top: rect.top - containerRect.top + container.scrollTop,
            height: rect.height,
        };
    }

    // 更新当前图片索引（IntersectionObserver 已维护，变动时返回新索引）
    function updateCurrentImageIndex(): number | null {
        if (isZooming.value) return null;
        return pickMostVisible();
    }

    // 页内偏移比例（0~1），用于恢复时对布局变化更稳健
    function computeOffsetRatio(): number | undefined {
        const m = measureImage(currentImageIndex.value);
        if (!m || m.height <= 0) return undefined;
        const offset = scrollPosition - m.top;
        if (offset < 0) return 0;
        if (offset > m.height) return 1;
        return Math.min(1, Math.max(0, offset / m.height));
    }

    // 防抖保存进度（只记录阅读位置，缩放属于全局设置不写入进度）
    const debouncedSaveProgress = useDebounceFn(() => {
        progressStore.saveProgress(
            currentComicPath(),
            currentImageIndex.value,
            scrollPosition,
            computeOffsetRatio(),
        );
    }, 500);

    /** 依据"容器顶部落在哪张图"计算锚点，纯读当前布局 */
    function computeAnchorFromLayout(): { index: number; ratio: number } | null {
        const container = viewerRef.value;
        if (!container) return null;

        const containerRect = container.getBoundingClientRect();
        const topEdge = containerRect.top + 1;
        let best: { index: number; ratio: number } | null = null;

        for (const [index, el] of imageRefs) {
            const rect = el.getBoundingClientRect();
            if (rect.bottom > topEdge) {
                const ratio = rect.height > 0 ? (topEdge - rect.top) / rect.height : 0;
                const clamped = Math.min(1, Math.max(0, ratio));
                if (!best || index < best.index) {
                    best = { index, ratio: clamped };
                }
            }
        }
        return best;
    }

    // 处理滚动，返回当前图片索引（已变化时）以免调用方再算一次
    function handleScroll(): number | null {
        if (!viewerRef.value) return null;
        scrollPosition = viewerRef.value.scrollTop;
        const changedIndex = updateCurrentImageIndex();
        // 在布局仍然有效时记下锚点，供尺寸变化后还原
        lastAnchor = computeAnchorFromLayout() ?? lastAnchor;
        debouncedSaveProgress();
        return changedIndex;
    }

    // 滚动到指定图片
    async function scrollToImage(index: number) {
        await nextTick();
        const el = imageRefs.get(index);
        if (el && viewerRef.value) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    // 立即滚动到指定图片（缩放时用，无动画）
    function scrollToImageInstant(index: number) {
        const el = imageRefs.get(index);
        if (el && viewerRef.value) {
            el.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
        }
    }

    // 滚动到指定位置
    async function scrollToPosition(position: number) {
        await nextTick();
        if (viewerRef.value) {
            viewerRef.value.scrollTop = position;
        }
    }

    // 恢复阅读进度
    async function restoreProgress(onLoadImage: (index: number) => Promise<void>) {
        const progress = await progressStore.getProgress(currentComicPath());
        if (!progress) return null;

        currentImageIndex.value = progress.lastImageIndex;

        // 先加载目标图片
        await onLoadImage(progress.lastImageIndex);
        await nextTick();

        // 优先使用语义锚点（页内偏移比例），布局变化后仍能定位；否则退回旧像素值
        if (progress.offsetRatio !== undefined && progress.offsetRatio !== null) {
            const m = measureImage(progress.lastImageIndex);
            if (m) {
                const target = m.top + m.height * progress.offsetRatio;
                await scrollToPosition(target);
                scrollPosition = target;
                return;
            }
        }

        await scrollToPosition(progress.scrollPosition);
        scrollPosition = progress.scrollPosition;
    }

    // 上一页
    function goToPrevPage(onPageChange?: () => void) {
        if (currentImageIndex.value > 0) {
            scrollToImage(currentImageIndex.value - 1);
            if (onPageChange) {
                setTimeout(() => {
                    onPageChange();
                }, 100);
            }
        }
    }

    // 下一页
    function goToNextPage(totalImages: number, onPageChange?: () => void) {
        if (currentImageIndex.value < totalImages - 1) {
            scrollToImage(currentImageIndex.value + 1);
            if (onPageChange) {
                setTimeout(() => {
                    onPageChange();
                }, 100);
            }
        }
    }

    /**
     * 取当前阅读位置的语义锚点（哪张图 + 页内比例）。
     * 优先用滚动时记录的值——布局变化后再读 DOM 已经来不及了。
     */
    function captureAnchor(): { index: number; ratio: number } | null {
        return lastAnchor ?? computeAnchorFromLayout();
    }

    /**
     * 按锚点还原滚动位置。
     * 布局（容器宽度）变化后图片高度会重排，像素值已失效，
     * 必须用"哪张图 + 页内比例"重新计算，否则会跳到别的图。
     */
    async function restoreAnchor(anchor: { index: number; ratio: number } | null): Promise<boolean> {
        if (!anchor) return false;
        // 等一帧，确保新尺寸已经完成布局
        await nextTick();
        const m = measureImage(anchor.index);
        if (!m) return false;
        const target = m.top + m.height * anchor.ratio;
        await scrollToPosition(target);
        scrollPosition = target;
        return true;
    }

    // 清理
    function clear() {
        observer?.disconnect();
        observer = null;
        visibleRatios.clear();
        imageRefs.clear();
        currentImageIndex.value = 0;
        scrollPosition = 0;
        lastAnchor = null;
        isZooming.value = false;
    }

    return {
        viewerRef,
        currentImageIndex,
        isZooming,
        setImageRef,
        refreshObserver,
        updateCurrentImageIndex,
        handleScroll,
        scrollToImage,
        scrollToImageInstant,
        scrollToPosition,
        captureAnchor,
        restoreAnchor,
        restoreProgress,
        goToPrevPage,
        goToNextPage,
        clear,
    };
}
