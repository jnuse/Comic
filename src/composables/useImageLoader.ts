import { ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useComicStore } from '../stores';

const isDev = import.meta.env.DEV;

export function useImageLoader() {
    const comicStore = useComicStore();

    // 图片 URL 的唯一所有权在 store，这里只做透传（保持响应式）
    const { loadedImages } = storeToRefs(comicStore);

    // 仅用于 UI 状态与去重；不持有 URL，也不负责 revoke
    const loadingStates = ref<Record<number, boolean>>({});
    const errorCounts = ref<Record<number, number>>({});

    const lastPreloadCenter = ref<number>(-1);
    const MAX_RETRY = 3;

    // 代际号：每次清除 / 切换漫画 / 重新预加载时自增，旧的预加载循环会自行退出
    let generation = 0;

    // 等待某张图片加载完成（替代轮询 setInterval）
    async function waitForImage(index: number, totalImages: number): Promise<void> {
        if (loadedImages.value[index]) return;
        if (index < 0 || index >= totalImages) return;
        try {
            await comicStore.loadImage(index);
        } catch {
            // 失败由调用方通过 loadedImages 判断
        }
    }

    // 加载单张图片
    async function loadImage(index: number, totalImages: number) {
        if (index < 0 || index >= totalImages) return;
        if (loadedImages.value[index] || loadingStates.value[index]) return;
        if ((errorCounts.value[index] || 0) >= MAX_RETRY) return;

        loadingStates.value[index] = true;
        const startTime = isDev ? performance.now() : 0;

        try {
            await comicStore.loadImage(index);
            delete errorCounts.value[index];
            if (isDev) {
                console.log(`[性能] 图片 ${index} 加载完成，耗时 ${(performance.now() - startTime).toFixed(2)}ms`);
            }
        } catch (e) {
            // “加载已取消”是预期行为（被淘汰或被新请求取代），不计入失败次数，
            // 否则快速滚动会让图片因重试上限而永久无法加载。
            const message = String(e);
            if (message.includes('已取消')) {
                if (isDev) console.log(`[性能] 图片 ${index} 加载被取消（不计失败）`);
                return;
            }
            console.error(`加载图片 ${index} 失败:`, e);
            errorCounts.value[index] = (errorCounts.value[index] || 0) + 1;
        } finally {
            delete loadingStates.value[index];
        }
    }

    // 按「中心优先、上下交替」的顺序预加载范围
    /**
     * @param centerIndex 预加载中心图片索引
     * @param totalImages 总图片数
     * @param force 强制重新执行
     * @param protect 必须保留的图片索引（如整页网格包含的所有图），不会被淘汰
     */
    /**
     * 按「页」预加载。
     *
     * 单图模式下"一页一张图"，按页与按图片天然等价；
     * 但网格 / 翻页模式下一页可能包含 N 张图，若仍按图片数计算，
     * 若按图片数计算，4 张/页时想覆盖下一页需要 4 倍的数量。
     *
     * 因此这里接收"要保留/预加载的页（图片索引）"，由调用方按页组装：
     * - keep: 必须保留的图片（当前页 + 前后各 N 页展平后的全部图片）
     * - center: 当前页首图，用于决定加载优先级
     */
    async function preloadPages(
        keep: number[],
        center: number,
        totalImages: number,
        force = false,
    ) {
        const keepSet = new Set(keep);

        /*
         * 保护：保留集为空时直接返回。
         * 否则会走完流程后用空集调用 evictOutOfRange，把所有已加载图片全部淘汰，
         * 表现为瀑布流「图片全没了」。
         */
        if (keepSet.size === 0) {
            if (isDev) console.log('[懒加载] 保留集为空，跳过');
            return;
        }

        const hasPending = keep.some(
            (i) => !loadedImages.value[i] && (errorCounts.value[i] || 0) < MAX_RETRY,
        );

        if (!force && !hasPending && center === lastPreloadCenter.value) {
            return;
        }

        lastPreloadCenter.value = center;
        // 递增代际：使上一轮循环立即失效，避免旧循环用过期的保留集淘汰新图片
        const myGeneration = ++generation;

        if (isDev) console.log(`[懒加载] 中心 ${center}, 保留 ${keep.length} 张`);

        // 加载顺序：中心优先，其余按与中心的距离由近到远
        const loadQueue = [...keep].sort((a, b) => Math.abs(a - center) - Math.abs(b - center));

        for (const index of loadQueue) {
            if (myGeneration !== generation) return;

            if (!loadedImages.value[index] && !loadingStates.value[index]) {
                await loadImage(index, totalImages);
                // 每加载一张让出控制权
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        }

        if (myGeneration !== generation) return;
        evictOutOfRange(keepSet);
    }

    // 释放不在保留集合中的图片（Blob URL 由 store 统一 revoke）
    function evictOutOfRange(keep: Set<number>) {
        // 保险：保留集为空时不淘汰任何图片，避免整屏空白
        if (keep.size === 0) return;

        const indices: number[] = [];
        Object.keys(loadedImages.value).forEach((key) => {
            const index = Number(key);
            if (keep.has(index)) return;
            indices.push(index);
        });
        if (isDev && indices.length > 0) {
            console.log(`[懒加载] 释放范围外图片:`, indices);
        }
        indices.forEach((index) => {
            evictImage(index);
        });
    }

    // 释放单张图片
    function evictImage(index: number) {
        delete loadingStates.value[index];
        // 淘汰后重置错误计数，避免历史失败阻止后续重新加载
        delete errorCounts.value[index];
        comicStore.evictImage(index);
    }

    // 清理所有加载状态；URL 由 store 负责释放
    function clearAll() {
        generation++;
        loadingStates.value = {};
        errorCounts.value = {};
        lastPreloadCenter.value = -1;
    }

    return {
        loadedImages,
        waitForImage,
        loadImage,
        preloadPages,
        evictImage,
        clearAll,
    };
}
