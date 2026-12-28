<template>
    <div ref="viewerRef" class="comic-viewer"
        :class="{
            'zoom-fit-width': zoomMode === 'fit-width',
            'zoom-fit-height': zoomMode === 'fit-height',
            'zoom-original': zoomMode === 'original',
            'is-fullscreen': isFullscreen,
            'is-paged': !isScrollMode,
        }"
        @scroll="handleScroll">
        <!-- 加载中 -->
        <div v-if="isLoading" class="loading-overlay">
            <div class="loading-spinner"></div>
            <span>加载中...</span>
        </div>

        <!-- 瀑布流 -->
        <div
            v-if="isScrollMode"
            class="images-container"
            :class="{ 'is-virtual': useVirtual }"
            :style="{ width: containerWidth, height: useVirtual ? `${virtual.totalHeight.value + 60}px` : undefined }"
        >
            <!-- 虚拟滚动：只渲染可视区附近的组，用绝对定位放到预计算位置 -->
            <template v-if="useVirtual">
                <ComicPage
                    v-for="groupIndex in virtual.renderedIndices.value"
                    :key="groupIndex"
                    :ref="(el: any) => registerGroupRef(groupIndex, el)"
                    :style="virtual.groupStyle(groupIndex)"
                    :images="images"
                    :page-images="layout.groups.value[groupIndex]"
                    :page-index="groupIndex"
                    :loaded-images="imageLoader.loadedImages.value"
                    :bookmarked="bookmarkedMap"
                    :aspect-ratio-style="aspectRatioStyle"
                    :zoom-mode="zoomMode"
                    :is-grid="layout.effectivePerPage.value > 1"
                    :is-right-to-left="layout.isRightToLeft.value"
                    :is-paged="false"
                    :grid-ratio="gridRatio"
                    @image-load="handleImageLoad"
                    @image-error="handleImageError"
                />
            </template>

            <!-- 普通渲染：组数较少时没必要虚拟化 -->
            <template v-else>
                <ComicPage
                    v-for="(groupImages, groupIndex) in layout.groups.value"
                    :key="groupIndex"
                    :ref="(el: any) => registerGroupRef(groupIndex, el)"
                    :images="images"
                    :page-images="groupImages"
                    :page-index="groupIndex"
                    :loaded-images="imageLoader.loadedImages.value"
                    :bookmarked="bookmarkedMap"
                    :aspect-ratio-style="aspectRatioStyle"
                    :zoom-mode="zoomMode"
                    :is-grid="layout.effectivePerPage.value > 1"
                    :is-right-to-left="layout.isRightToLeft.value"
                    :is-paged="false"
                    :grid-ratio="gridRatio"
                    @image-load="handleImageLoad"
                    @error="handleImageError"
                />
            </template>
        </div>

        <!-- 翻页模式：只渲染当前页 -->
        <div v-else class="paged-container" :style="{ width: containerWidth }">
            <ComicPage
                v-if="currentPageImages"
                :key="currentPage"
                :images="images"
                :page-images="currentPageImages"
                :page-index="currentPage"
                :loaded-images="imageLoader.loadedImages.value"
                :bookmarked="bookmarkedMap"
                :aspect-ratio-style="aspectRatioStyle"
                :zoom-mode="zoomMode"
                :is-grid="layout.effectivePerPage.value > 1"
                :is-right-to-left="layout.isRightToLeft.value"
                :is-paged="true"
                :grid-ratio="gridRatio"
                @image-load="handleImageLoad"
                @image-error="handleImageError"
            />
        </div>

        <!-- 悬浮工具栏 -->
        <ComicToolbar
            :current-page="currentIndex"
            :total-pages="totalUnits"
            :is-bookmarked="isCurrentBookmarked"
            :zoom-level="customZoom"
            :is-fullscreen="isFullscreen"
            @prev-page="handlePrevPage"
            @next-page="handleNextPage"
            @toggle-bookmark="toggleCurrentBookmark"
            @zoom-in="$emit('zoom-in')"
            @zoom-out="$emit('zoom-out')"
            @toggle-fullscreen="$emit('toggle-fullscreen')"
            @close="$emit('close')"
            @jump-to-page="handleJumpToPage"
        />

        <!-- 进度条 -->
        <div class="progress-bar">
            <div class="progress-fill" :style="{ width: progressPercent + '%' }"></div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue';
import type { ImageInfo, ZoomMode, AspectRatio, ReadingMode, PageTurnMode, GridRatio } from '../types';
import { useBookmarkStore, useProgressStore } from '../stores';
import { useImageLoader } from '../composables/useImageLoader';
import { useScrollManager } from '../composables/useScrollManager';
import ComicPage from './ComicPage.vue';
import ComicToolbar from './ComicToolbar.vue';
import { usePageLayout } from '../composables/usePageLayout';
import { useVirtualScroll } from '../composables/useVirtualScroll';
import { collectKeepIndices } from '../composables/pageLayoutCore';

const isDev = import.meta.env.DEV;

const props = defineProps<{
    images: ImageInfo[];
    comicPath: string;
    comicName: string;
    zoomMode: ZoomMode;
    customZoom: number;
    /** 预加载页数：当前页前后各预加载多少页 */
    preloadPages: number;
    aspectRatio: AspectRatio;
    customAspectWidth: number;
    customAspectHeight: number;
    isFullscreen: boolean;
    readingMode: ReadingMode;
    pageTurnMode: PageTurnMode;
    imagesPerPage: number;
    gridRatio: GridRatio;
}>();

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'zoom-in'): void;
    (e: 'zoom-out'): void;
    (e: 'toggle-fullscreen'): void;
    (e: 'image-change', index: number): void;
    (e: 'ready'): void;
}>();

const bookmarkStore = useBookmarkStore();
const progressStore = useProgressStore();
const imageLoader = useImageLoader();
const scrollManager = useScrollManager(() => props.comicPath);

// 分页布局（阅读方向 + 每页张数）
const layout = usePageLayout({
    images: () => props.images,
    readingMode: () => props.readingMode,
    pageTurnMode: () => props.pageTurnMode,
    imagesPerPage: () => props.imagesPerPage,
});

// 状态
const isLoading = ref(false);
const { viewerRef } = scrollManager;

// 容器可用宽度（px），虚拟滚动需要用它把宽高比换算成像素高度
const containerPx = ref(0);
let containerRo: ResizeObserver | null = null;

function measureContainer() {
    const el = viewerRef.value;
    if (!el) return;
    // 容器宽度随 zoomMode 变化：custom 用百分比，其余撑满可用宽度
    const avail = el.clientWidth;
    containerPx.value = props.zoomMode === 'custom'
        ? Math.round(avail * (props.customZoom / 100))
        : avail;
}

// 瀑布流还是翻页模式（后续多处依赖，必须最先定义，避免 TDZ 报错）
const isScrollMode = computed(() => props.pageTurnMode === 'scroll');

// 瀑布流虚拟滚动：只渲染可视区附近的组
const virtual = useVirtualScroll({
    viewerRef,
    images: () => props.images,
    groups: () => layout.groups.value,
    effectivePerPage: () => layout.effectivePerPage.value,
    gridRatio: () => props.gridRatio,
    containerWidth: () => containerPx.value,
    zoomMode: () => props.zoomMode,
    overscanScreens: 1,
});
/*
 * 是否启用虚拟滚动。
 * 必须等容器宽度测量完成（containerPx > 0）才启用：
 * 宽度为 0 时所有页高度算作 0、偏移全为 0，会全部叠在顶部重叠。
 */
const useVirtual = computed(
    () => isScrollMode.value && layout.pageCount.value > 12 && containerPx.value > 0,
);

/*
 * 虚拟滚动开关切换时（例如容器宽度短暂为 0、或页数越过阈值），
 * 会整批卸载/重建 ComicPage，需要清理旧引用并重建 observer，
 * 否则当前页判定会指向已销毁的节点。
 */
watch(useVirtual, async (enabled) => {
    groupRefs.clear();
    await nextTick();
    if (isScrollMode.value) {
        scrollManager.refreshObserver();
    }
    if (enabled) {
        virtual.measureViewport();
    }
});


// 翻页模式下的当前页
const currentPage = ref(0);

// 翻页模式下当前页包含的图片索引
const currentPageImages = computed(() => layout.pages.value[currentPage.value] ?? null);

// 书签状态映射（供 ComicPage 使用）
const bookmarkedMap = computed<Record<number, boolean>>(() => {
    const map: Record<number, boolean> = {};
    props.images.forEach((_, index) => {
        map[index] = bookmarkStore.isBookmarked(props.comicPath, index);
    });
    return map;
});

// 瀑布流下的网格块引用
const groupRefs = new Map<number, HTMLElement>();
function registerGroupRef(groupIndex: number, el: any) {
    const node: HTMLElement | null = el?.$el ?? null;
    if (node) groupRefs.set(groupIndex, node);
    else groupRefs.delete(groupIndex);

    // 把该组首图索引注册给 scrollManager，供 IntersectionObserver 判定当前页。
    // 卸载（node 为 null）时同样要传 null 清理，否则虚拟/普通渲染切换后
    // 会残留指向已销毁节点的引用。
    const firstImage = layout.groups.value[groupIndex]?.[0];
    if (firstImage !== undefined) {
        scrollManager.setImageRef(firstImage, node);
    }
}

// 图片索引 -> 页索引（翻页模式用）
function pageOfImage(imageIndex: number): number {
    return layout.imageToPage.value[imageIndex] ?? 0;
}

// 图片索引 -> 组索引（瀑布流模式用）
function groupOfImage(imageIndex: number): number {
    return layout.imageToGroup.value[imageIndex] ?? 0;
}

// 等第一张图加载完（替代轮询 setInterval）
async function waitFirstImage(totalImages: number) {
    if (totalImages === 0) return;
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 5000));
    await Promise.race([
        imageLoader.waitForImage(0, totalImages),
        timeout,
    ]);
}

// 说明：父组件用 :key="currentComic.path" 让本组件按漫画重建，
// 因此不需要再监听 comicPath 变化（重建即重新走 onMounted）。

// 触发懒加载的函数
/**
 * 按「页」组装需要保留的图片索引。
 *
 * 单图模式下一页就是一张图，与原来按图片数计算等价；
 * 网格 / 翻页模式下一页含 N 张图，必须整页保留，
 * 否则 3 页的设定在 4 张/页时连下一页都覆盖不到。
 */
function collectKeepPages(centerPage: number): number[] {
    return collectKeepIndices(layout.pages.value, centerPage, props.preloadPages);
}

function triggerLazyLoad() {
    const rawIndex = scrollManager.currentImageIndex.value;
    if (rawIndex === null || rawIndex === undefined) return;
    if (scrollManager.isZooming.value) return;

    const centerPage = layout.imageToPage.value[rawIndex] ?? 0;
    if (isDev) console.log('[懒加载触发] 当前页:', centerPage);

    imageLoader.preloadPages(
        collectKeepPages(centerPage),
        layout.pages.value[centerPage]?.[0] ?? rawIndex,
        props.images.length,
    );
}

// 监听缩放变化
watch(
    () => [props.customZoom, props.zoomMode],
    async () => {
        if (scrollManager.isZooming.value) return;
        scrollManager.isZooming.value = true;

        /*
         * 缩放会改变容器实际宽度（custom 模式按百分比），
         * 必须重新测量，否则虚拟滚动仍按旧宽度计算高度，
         * 与实际渲染不一致 -> 行间出现空隙。
         */
        const anchorPage = currentIndex.value;
        await nextTick();
        measureContainer();
        virtual.measureViewport();
        await nextTick();

        if (isScrollMode.value) {
            // 缩放后保持在同一页
            if (useVirtual.value) {
                virtual.scrollToGroup(anchorPage);
            } else {
                const firstImage = layout.pages.value[anchorPage]?.[0];
                if (firstImage !== undefined) scrollManager.scrollToImageInstant(firstImage);
            }
        }

        setTimeout(() => {
            scrollManager.isZooming.value = false;
        }, 100);
    }
);

// 计算属性
const containerWidth = computed(() => {
    switch (props.zoomMode) {
        case 'fit-width':
            return '100%';
        case 'fit-height':
            return 'auto';
        case 'original':
            return 'auto';
        case 'custom':
            return `${props.customZoom}%`;
        default:
            return '100%';
    }
});

const aspectRatioStyle = computed(() => {
    if (props.aspectRatio === 'auto') {
        return {};
    }

    let width: number, height: number;

    switch (props.aspectRatio) {
        case '3:4':
            width = 3; height = 4;
            break;
        case '9:16':
            width = 9; height = 16;
            break;
        case '1:1':
            width = 1; height = 1;
            break;
        case '4:3':
            width = 4; height = 3;
            break;
        case '16:9':
            width = 16; height = 9;
            break;
        case 'custom':
            width = props.customAspectWidth || 3;
            height = props.customAspectHeight || 4;
            break;
        default:
            return {};
    }

    return {
        aspectRatio: `${width} / ${height}`,
        objectFit: 'contain' as const,
    };
});

// 当前页码（0-based）：翻页模式用页索引，瀑布流用图片索引
// 当前"单元"在两种模式下都统一成图片索引：
// - 瀑布流：就是滚动到的那张图
// - 翻页：当前页的首图
// 当前页索引（0-based）
/*
 * 瀑布流下用"同步锚点"记录当前页：
 * currentImageIndex 由 IntersectionObserver 异步更新，快速连按方向键时
 * 它还是旧值，会导致连按多次只前进一页。因此跳转后立即写入 anchor，
 * 待滚动稳定（IO 回填新值）后再放开锚点。
 */
const pageAnchor = ref<number | null>(null);

/*
 * 最后所看的图片索引。
 * 模式切换时 isScrollMode 已经改变，无法再用 currentAnchorImage 取旧值，
 * 因此单独维护："瀑布流跟随滚动、翻页跟随页首图"。
 */
const lastKnownImage = ref(0);
watch(
    () => [scrollManager.currentImageIndex.value, currentPage.value] as const,
    () => {
        if (isScrollMode.value) {
            const raw = scrollManager.currentImageIndex.value;
            if (typeof raw === 'number') lastKnownImage.value = raw;
        } else {
            const first = layout.pages.value[currentPage.value]?.[0];
            if (first !== undefined) lastKnownImage.value = first;
        }
    },
    { immediate: true },
);

/*
 * 阅读模式 / 每页张数 / 翻页方式变化时，自动跳到"包含当前所看图片"的新页。
 *
 * 分页结构变了（例如 4 张/页 -> 1 张/页），图片索引与页索引的对应关系随之改变，
 * 若不处理会停留在错误的页上。这里以"当前可见图片"为锚点重新定位，
 * 保证切换后仍然看着同一张图。
 */
watch(
    () => [props.readingMode, props.imagesPerPage, props.pageTurnMode] as const,
    async ([, , newTurn], prev) => {
        const anchorImage = lastKnownImage.value;
        const oldTurn = prev?.[2];

        // 进入翻页模式时先同步当前页，避免沿用瀑布流的页索引
        if (newTurn === 'paged' && newTurn !== oldTurn) {
            currentPage.value = layout.imageToPage.value[anchorImage] ?? 0;
        }

        const targetPage = layout.imageToPage.value[anchorImage];
        if (targetPage === undefined) return;

        const maxPage = Math.max(0, layout.pageCount.value - 1);
        const page = Math.min(targetPage, maxPage);

        if (isScrollMode.value) {
            // 瀑布流：滚到该页，让画面与切换前对齐
            setPageAnchor(page);
            await nextTick();
            if (useVirtual.value) {
                virtual.scrollToGroup(page);
            } else {
                const firstImage = layout.pages.value[page]?.[0];
                if (firstImage !== undefined) scrollManager.scrollToImageInstant(firstImage);
            }
            requestAnimationFrame(() => triggerLazyLoad());
        } else {
            // 翻页模式：直接切到该页
            currentPage.value = page;
            nextTick(() => {
                if (viewerRef.value) viewerRef.value.scrollTop = 0;
            });
        }
    },
);



const currentIndex = computed(() => {
    if (!isScrollMode.value) return currentPage.value;
    if (pageAnchor.value !== null) return pageAnchor.value;
    const raw = scrollManager.currentImageIndex.value;
    return layout.imageToPage.value[raw] ?? 0;
});

// 写入锚点，并在短暂延时后释放，交还给真实滚动位置
let anchorTimer: number | null = null;
function setPageAnchor(pageIndex: number) {
    pageAnchor.value = pageIndex;
    if (anchorTimer !== null) clearTimeout(anchorTimer);
    anchorTimer = window.setTimeout(() => {
        anchorTimer = null;
        pageAnchor.value = null;
    }, 400);
}

// 总页数：pages 在两种翻页方式下定义一致（都是网格块），可直接用作页码上限
const totalUnits = computed(() => layout.pageCount.value);

const progressPercent = computed(() => {
    if (totalUnits.value === 0) return 0;
    return ((currentIndex.value + 1) / totalUnits.value) * 100;
});

// 当前页对应的锚点图片索引（书签以该图片为准）
const currentAnchorImage = computed(() => {
    if (isScrollMode.value) return scrollManager.currentImageIndex.value;
    return layout.pages.value[currentPage.value]?.[0] ?? 0;
});

const isCurrentBookmarked = computed(() =>
    bookmarkStore.isBookmarked(props.comicPath, currentAnchorImage.value),
);

async function toggleCurrentBookmark() {
    await bookmarkStore.toggleBookmark(
        props.comicPath,
        props.comicName,
        currentAnchorImage.value,
    );
}

// 上一页 / 下一页（翻页模式按页切换，瀑布流模式按图滚动）
function handlePrevPage() {
    if (!isScrollMode.value) {
        goToPage(currentPage.value - 1);
        return;
    }
    /*
     * 瀑布流统一按"页"翻：
     * 原先单图模式走 scrollManager.goToNextPage，它依赖 imageRefs 查找 DOM，
     * 但虚拟滚动下远处页面并未渲染，找不到元素就直接返回（表现为按键无反应）。
     * 这里统一用 currentIndex（页索引）±1，交给 scrollToGroup 按预计算偏移跳转。
     */
    scrollToGroup(currentIndex.value - 1);
}

function handleNextPage() {
    if (!isScrollMode.value) {
        goToPage(currentPage.value + 1);
        return;
    }
    scrollToGroup(currentIndex.value + 1);
}

// 瀑布流下滚动到指定网格块
function scrollToGroup(groupIndex: number) {
    const max = Math.max(0, layout.groups.value.length - 1);
    const target = Math.max(0, Math.min(max, groupIndex));
    const firstImage = layout.groups.value[target]?.[0];
    if (firstImage === undefined) return;

    // 立即写入锚点：保证连续按键时每次都基于最新的目标页前进/后退
    setPageAnchor(target);

    if (useVirtual.value) {
        // 虚拟滚动：目标组可能未渲染，直接用预计算偏移跳转
        virtual.scrollToGroup(target);
        requestAnimationFrame(() => {
            triggerLazyLoad();
        });
        return;
    }

    scrollManager.scrollToImage(firstImage);
    setTimeout(() => triggerLazyLoad(), 120);
}

// 翻页模式下切页
function goToPage(page: number) {
    const max = Math.max(0, layout.pageCount.value - 1);
    const target = Math.max(0, Math.min(max, page));
    if (target === currentPage.value) return;
    currentPage.value = target;

    const pageImages = layout.pages.value[target] ?? [];
    const firstImage = pageImages[0] ?? 0;

    emit('image-change', firstImage);
    // 预加载目标页前后各 preloadPages 页，当前页所有图片都在保留集内
    imageLoader.preloadPages(collectKeepPages(target), firstImage, props.images.length, true);

    // 切页后回到页首（长图页滚动过之后尤其需要）
    nextTick(() => {
        if (viewerRef.value) viewerRef.value.scrollTop = 0;
    });

    // 翻页模式没有滚动事件，需在切页时直接写入进度
    progressStore.saveProgress(
        props.comicPath,
        firstImage,
        0, // 翻页无滚动位置
        0, // 页内偏移固定为顶部
    );
}

// 跳转到指定页（工具栏传入的是图片索引，需换算）
async function handleJumpToPage(pageIndex: number) {
    if (!isScrollMode.value) {
        goToPage(pageIndex);
        return;
    }
    // 瀑布流：滚动到该页（网格块）
    setPageAnchor(pageIndex);
    if (useVirtual.value) {
        virtual.scrollToGroup(pageIndex);
        requestAnimationFrame(() => triggerLazyLoad());
        return;
    }
    const firstImage = layout.pages.value[pageIndex]?.[0];
    if (firstImage === undefined) return;
    if (isDev) console.log('[懒加载触发] 跳转到页', pageIndex);
    await scrollManager.scrollToImage(firstImage);
    setTimeout(() => {
        triggerLazyLoad();
    }, 100);
}

/*
 * 滚动处理：
 * - 用 requestAnimationFrame 合并同一帧内的多次 scroll 事件
 * - 用时间戳判断"滚动停止 300ms"，避免每帧创建/销毁 setTimeout
 */
let scrollRafId: number | null = null;
let lastScrollAt = 0;

function handleScroll() {
    /*
     * 翻页模式同样可以滚动（一页内容可能比视口长，例如 original 模式的长图），
     * 但当前页由 currentPage 决定，滚动只改变页内位置，不能反过来改写页码。
     * 因此这里仅做滚动位置与进度的记录，不参与 IO 判定。
     */
    if (!isScrollMode.value) {
        schedulePagedProgressSave();
        return;
    }

    lastScrollAt = performance.now();

    if (scrollRafId !== null) return;
    scrollRafId = requestAnimationFrame(() => {
        scrollRafId = null;
        // 驱动虚拟滚动更新可视区
        virtual.onScroll();
        const newIndex = scrollManager.handleScroll();
        if (newIndex !== null) {
            emit('image-change', newIndex);
        }
    });

    scheduleIdleCheck();
}

/*
 * 翻页模式下的滚动进度保存：
 * 一页可能比视口长（original / fit-height），需要记住页内滚到哪，
 * 但绝不能因为滚动而改变"第几页"。
 */
let pagedSaveTimer: number | null = null;
function schedulePagedProgressSave() {
    if (pagedSaveTimer !== null) clearTimeout(pagedSaveTimer);
    pagedSaveTimer = window.setTimeout(() => {
        pagedSaveTimer = null;
        const el = viewerRef.value;
        if (!el) return;

        const pageImages = layout.pages.value[currentPage.value] ?? [];
        const firstImage = pageImages[0] ?? 0;

        // 页内偏移比例：相对当前页高度
        const pageEl = el.querySelector<HTMLElement>('.comic-page');
        const height = pageEl?.scrollHeight ?? el.scrollHeight;
        const ratio = height > 0 ? Math.min(1, Math.max(0, el.scrollTop / height)) : 0;

        progressStore.saveProgress(
            props.comicPath,
            firstImage,
            el.scrollTop,
            ratio,
        );
    }, 500);
}

// 空闲检测：滚动停止 300ms 后触发懒加载
let idleCheckId: number | null = null;
function scheduleIdleCheck() {
    if (idleCheckId !== null) return;
    idleCheckId = window.setTimeout(() => {
        idleCheckId = null;
        if (performance.now() - lastScrollAt < 300) {
            // 仍在滚动，继续等待
            scheduleIdleCheck();
            return;
        }
        triggerLazyLoad();
    }, 300);
}

function handleImageLoad(_index: number) {
    // 图片加载完成
}

function handleImageError(index: number) {
    console.error(`图片 ${index} 加载错误`);
}

async function restoreProgress() {
    /*
     * 翻页模式：进度里存的是"目标图片索引 + 页内偏移比例"。
     * 先切到对应页并加载目标图，再按比例还原页内滚动位置。
     */
    if (!isScrollMode.value) {
        const progress = await progressStore.getProgress(props.comicPath);
        if (progress) {
            const targetPage = pageOfImage(progress.lastImageIndex);
            currentPage.value = Math.min(targetPage, Math.max(0, layout.pageCount.value - 1));

            imageLoader.preloadPages(
                collectKeepPages(currentPage.value),
                layout.pages.value[currentPage.value]?.[0] ?? progress.lastImageIndex,
                props.images.length,
                true,
            );
            await imageLoader.waitForImage(progress.lastImageIndex, props.images.length);
            await nextTick();

            // 还原页内滚动位置
            const el = viewerRef.value;
            if (el) {
                const pageEl = el.querySelector<HTMLElement>('.comic-page');
                const height = pageEl?.scrollHeight ?? el.scrollHeight;
                const ratio = progress.offsetRatio ?? 0;
                el.scrollTop = ratio > 0 ? height * ratio : progress.scrollPosition;
            }

        }
        return;
    }

    // 虚拟滚动下，目标组可能不在渲染范围内，
    // 先把滚动位置直接设到它，使其实例化后再走常规恢复流程
    if (useVirtual.value) {
        const progress = await progressStore.getProgress(props.comicPath);
        if (progress) {
            const targetGroup = groupOfImage(progress.lastImageIndex);
            virtual.scrollToGroup(targetGroup);
            await nextTick();
        }
    }

    await scrollManager.restoreProgress(
        async (index) => {
            // 触发预加载（后台异步执行），并等待目标图片加载完成
            const targetPage = pageOfImage(index);
            imageLoader.preloadPages(
                collectKeepPages(targetPage),
                layout.pages.value[targetPage]?.[0] ?? index,
                props.images.length,
                true,
            );
            await imageLoader.waitForImage(index, props.images.length);
        }
    );

}

// 键盘事件
function handleKeyDown(event: KeyboardEvent) {
    // 正在输入框内编辑时交给输入框处理
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
    }
    // 其他带修饰键的组合不拦截（如 Ctrl+滚轮/快捷键）
    if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
    }

    // 日漫从右到左：左右方向键语义反转
    const rtl = layout.isRightToLeft.value;

    switch (event.key) {
        case 'ArrowUp':
        case 'PageUp':
            event.preventDefault();
            handlePrevPage();
            break;
        case 'ArrowDown':
        case 'PageDown':
        case ' ':
            event.preventDefault();
            handleNextPage();
            break;
        case 'ArrowRight':
            event.preventDefault();
            // 日漫：右方向键 = 上一页
            rtl ? handlePrevPage() : handleNextPage();
            break;
        case 'ArrowLeft':
            event.preventDefault();
            rtl ? handleNextPage() : handlePrevPage();
            break;
        case 'Home':
            event.preventDefault();
            handleJumpToPage(0);
            break;
        case 'End':
            event.preventDefault();
            handleJumpToPage(Math.max(0, layout.pageCount.value - 1));
            break;
    }
}

// 鼠标滚轮缩放
function handleWheel(event: WheelEvent) {
    // 只有按住 Ctrl 键时才触发缩放
    if (!event.ctrlKey) {
        return;
    }
    
    event.preventDefault();
    
    // deltaY < 0 表示向上滚动（放大），> 0 表示向下滚动（缩小）
    if (event.deltaY < 0) {
        emit('zoom-in');
    } else {
        emit('zoom-out');
    }
}

// 生命周期
onMounted(async () => {
    isLoading.value = true;

    // 触发预加载（后台异步执行）：从第 0 页开始
    imageLoader.preloadPages(collectKeepPages(0), 0, props.images.length, true);

    // 等待第一张图片加载完成
    await waitFirstImage(props.images.length);

    isLoading.value = false;
    await restoreProgress();
    await nextTick();

    // 容器此时已挂载，重建 observer 以绑定正确的滚动 root（仅瀑布流需要）
    if (isScrollMode.value) {
        scrollManager.refreshObserver();
        measureContainer();
        virtual.measureViewport();
        if (typeof ResizeObserver !== 'undefined' && viewerRef.value) {
            const el = viewerRef.value;
            let lastWidth = el.clientWidth;

            // 翻页模式由页码决定位置，无需按像素还原
            const resizeObserver = new ResizeObserver(() => {
                const width = el.clientWidth;
                if (width === lastWidth) {
                    // 高度变化（如工具栏）不影响宽度锚定
                    measureContainer();
                    virtual.measureViewport();
                    return;
                }

                // 宽度变化会重排所有图片高度，像素滚动值随之失效。
                // 在重排前记下"哪张图 + 页内比例"，重排后按新布局还原，
                // 否则打开侧栏面板/切换全屏会跳到别的图。
                const anchor = isScrollMode.value ? scrollManager.captureAnchor() : null;
                lastWidth = width;
                measureContainer();
                virtual.measureViewport();
                if (anchor) {
                    void scrollManager.restoreAnchor(anchor);
                }
            });
            containerRo = resizeObserver;
            containerRo.observe(el);
        }
    }

    window.addEventListener('keydown', handleKeyDown);
    
    // 添加滚轮事件监听
    if (viewerRef.value) {
        viewerRef.value.addEventListener('wheel', handleWheel, { passive: false });
    }

    // 进度恢复完成，通知父组件可以执行延迟跳转（如书签定位）
    emit('ready');
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeyDown);
    
    // 移除滚轮事件监听
    if (viewerRef.value) {
        viewerRef.value.removeEventListener('wheel', handleWheel);
    }
    
    if (scrollRafId !== null) {
        cancelAnimationFrame(scrollRafId);
        scrollRafId = null;
    }
    containerRo?.disconnect();
    containerRo = null;
    if (anchorTimer !== null) {
        clearTimeout(anchorTimer);
        anchorTimer = null;
    }
    if (idleCheckId !== null) {
        clearTimeout(idleCheckId);
        idleCheckId = null;
    }
    if (pagedSaveTimer !== null) {
        clearTimeout(pagedSaveTimer);
        pagedSaveTimer = null;
    }

    imageLoader.clearAll();
});

// 对外暴露：翻页模式按页换算，瀑布流模式滚动定位
async function scrollToImage(index: number) {
    if (!isScrollMode.value) {
        goToPage(pageOfImage(index));
        return;
    }
    await scrollManager.scrollToImage(index);
}

defineExpose({
    scrollToImage,
    scrollToPosition: scrollManager.scrollToPosition,
    currentImageIndex: scrollManager.currentImageIndex,
});
</script>

<style scoped>
.comic-viewer {
    position: relative;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    /* original 模式下图片可能超宽，允许横向滚动而不是被裁切 */
    overflow-x: auto;
    background-color: var(--viewer-bg);
}


.loading-overlay {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background-color: rgba(0, 0, 0, 0.5);
    color: white;
    z-index: 100;
}

.loading-spinner {
    width: 40px;
    height: 40px;
    border: 4px solid rgba(255, 255, 255, 0.3);
    border-top-color: white;
    border-radius: 50%;
    animation: spin 1s linear infinite;
    margin-bottom: 10px;
}

@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}

.images-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin: 0 auto;
    padding-bottom: 60px;
}

/*
 * 虚拟滚动容器：高度由预计算的 totalHeight 给出，
 * 子元素用绝对定位放在各自的偏移位置，因此必须 relative + 去掉 padding
 * （padding 会让实际内容高度与预计算值不一致，导致滚动条跳动）。
 */
.images-container.is-virtual {
    position: relative;
    display: block;
    padding-bottom: 0;
}


/* 翻页模式容器：占满视口，单页居中 */
/*
 * 翻页容器：内容按 zoomMode 决定尺寸，可能小于或大于视口。
 * 用 min-height 而非固定 height，让大图可以撑开并滚动；
 * align-items: safe center 保证内容超出时不会被裁掉顶部。
 */
.paged-container {
    width: 100%;
    min-height: 100%;
    margin: 0 auto;
    display: flex;
    align-items: safe center;
    justify-content: center;
    padding-bottom: 60px;
    box-sizing: border-box;
}

/* 日漫从右到左的语义提示（网格内部已用 direction: rtl 处理） */
.comic-viewer.zoom-fit-width .paged-container {
    width: 100%;
}

/* fit-width / custom / auto 的尺寸由 ComicImage 内部按比例锁定，
   fit-height / original 的尺寸也在 ComicImage 内处理，这里不再用 :deep 覆盖。 */

.progress-bar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 3px;
    background-color: var(--progress-bg);
    z-index: 50;
}

.progress-fill {
    height: 100%;
    background-color: var(--primary-color);
    transition: width 0.2s;
}
</style>
