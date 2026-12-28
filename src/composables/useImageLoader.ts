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
     * @param preloadCount 上下各预加载多少张
     * @param totalImages 总图片数
     * @param force 强制重新执行
     * @param protect 必须保留的图片索引（如整页网格包含的所有图），不会被淘汰
     */
    async function preloadRange(
        centerIndex: number,
        preloadCount: number,
        totalImages: number,
        force = false,
        protect: number[] = [],
    ) {
        const startIndex = Math.max(0, centerIndex - preloadCount);
        const endIndex = Math.min(totalImages - 1, centerIndex + preloadCount);

        // 范围内还有未加载且未达重试上限的图片时，不应跳过
        const hasPending = (() => {
            for (let i = startIndex; i <= endIndex; i++) {
                if (!loadedImages.value[i] && (errorCounts.value[i] || 0) < MAX_RETRY) {
                    return true;
                }
            }
            return false;
        })();

        if (!force && !hasPending && centerIndex === lastPreloadCenter.value) {
            return;
        }

        lastPreloadCenter.value = centerIndex;
        // 递增代际：使上一轮预加载循环立即失效，
        // 避免旧循环用它自己的旧范围执行淘汰，踢掉刚加载的图片。
        const myGeneration = ++generation;

        if (isDev) console.log(`[懒加载] 中心 ${centerIndex}, 范围 ${startIndex}-${endIndex}`);

        const loadQueue: number[] = [centerIndex];
        for (let offset = 1; offset <= preloadCount; offset++) {
            const prevIndex = centerIndex - offset;
            const nextIndex = centerIndex + offset;
            if (prevIndex >= startIndex) loadQueue.push(prevIndex);
            if (nextIndex <= endIndex) loadQueue.push(nextIndex);
        }

        for (const index of loadQueue) {
            // 已被清除 / 切换漫画 / 发起新一轮预加载 → 立刻退出，避免用旧范围淘汰新图片
            if (myGeneration !== generation) return;

            if (!loadedImages.value[index] && !loadingStates.value[index]) {
                await loadImage(index, totalImages);
                // 每加载一张让出控制权
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        }

        if (myGeneration !== generation) return;
        evictOutOfRange(startIndex, endIndex, protect);
    }

    // 释放范围外的图片（Blob URL 由 store 统一 revoke）
    // 注意：保护当前可见页（含整页网格），避免因范围边界计算把正在看的图干掉
    function evictOutOfRange(startIndex: number, endIndex: number, protect: number[] = []) {
        const protectedSet = new Set<number>(protect);
        protectedSet.add(lastPreloadCenter.value);
        const indices: number[] = [];
        Object.keys(loadedImages.value).forEach((key) => {
            const index = Number(key);
            if (protectedSet.has(index)) return;
            if (index < startIndex || index > endIndex) indices.push(index);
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
        preloadRange,
        evictImage,
        clearAll,
    };
}
