<template>
    <div ref="viewerRef" class="comic-viewer"
        :class="{ 
            'zoom-fit-width': zoomMode === 'fit-width', 
            'zoom-fit-height': zoomMode === 'fit-height', 
            'zoom-original': zoomMode === 'original',
            'is-fullscreen': isFullscreen 
        }"
        @scroll="handleScroll">
        <!-- 加载中 -->
        <div v-if="isLoading" class="loading-overlay">
            <div class="loading-spinner"></div>
            <span>加载中...</span>
        </div>

        <!-- 瀑布流：按页容器纵向排列 -->
        <div v-if="isScrollMode" class="images-container" :style="{ width: containerWidth }">
            <ComicPage
                v-for="(pageImages, pageIndex) in layout.pages.value"
                :key="pageIndex"
                :ref="(el: any) => registerPageRef(pageIndex, el)"
                :images="images"
                :page-images="pageImages"
                :page-index="pageIndex"
                :loaded-images="imageLoader.loadedImages.value"
                :bookmarked="bookmarkedMap"
                :aspect-ratio-style="aspectRatioStyle"
                :zoom-mode="zoomMode"
                :is-grid="layout.effectivePerPage.value > 1"
                :is-right-to-left="layout.isRightToLeft.value"
                :is-paged="false"
                @image-load="handleImageLoad"
                @image-error="handleImageError"
            />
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
import type { ImageInfo, ZoomMode, AspectRatio, ReadingMode, PageTurnMode } from '../types';
import { useBookmarkStore } from '../stores';
import { useImageLoader } from '../composables/useImageLoader';
import { useScrollManager } from '../composables/useScrollManager';
import ComicPage from './ComicPage.vue';
import ComicToolbar from './ComicToolbar.vue';
import { usePageLayout } from '../composables/usePageLayout';

const isDev = import.meta.env.DEV;

const props = defineProps<{
    images: ImageInfo[];
    comicPath: string;
    comicName: string;
    zoomMode: ZoomMode;
    customZoom: number;
    preloadCount: number;
    aspectRatio: AspectRatio;
    customAspectWidth: number;
    customAspectHeight: number;
    isFullscreen: boolean;
    readingMode: ReadingMode;
    pageTurnMode: PageTurnMode;
    imagesPerPage: number;
}>();

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'zoom-in'): void;
    (e: 'zoom-out'): void;
    (e: 'toggle-fullscreen'): void;
    (e: 'image-change', index: number): void;
    (e: 'restore-zoom', zoomMode: string, customZoom: number): void;
    (e: 'ready'): void;
}>();

const bookmarkStore = useBookmarkStore();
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
const scrollEndTimer = ref<number | null>(null);

// 翻页模式下的当前页
const currentPage = ref(0);
const isScrollMode = computed(() => props.pageTurnMode === 'scroll');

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

// 页容器引用（瀑布流模式下用于滚动定位）
const pageRefs = new Map<number, HTMLElement>();
function registerPageRef(pageIndex: number, el: any) {
    const node: HTMLElement | null = el?.$el ?? null;
    if (node) pageRefs.set(pageIndex, node);
    else pageRefs.delete(pageIndex);

    // 把该页首图索引注册给 scrollManager，供 IntersectionObserver 判定当前页
    const firstImage = layout.pages.value[pageIndex]?.[0];
    if (firstImage !== undefined) {
        scrollManager.setImageRef(firstImage, node);
    }
}

// 图片索引 -> 页索引（用于把当前图片映射到翻页位置）
function pageOfImage(imageIndex: number): number {
    return layout.imageToPage.value[imageIndex] ?? 0;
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
function triggerLazyLoad() {
    const currentIndex = scrollManager.currentImageIndex.value;
    if (currentIndex !== null && currentIndex !== undefined && !scrollManager.isZooming.value) {
        if (isDev) console.log('[懒加载触发] 滚动结束，当前图片:', currentIndex);
        imageLoader.preloadRange(currentIndex, props.preloadCount, props.images.length);
    }
}

// 监听缩放变化
watch(
    () => [props.customZoom, props.zoomMode],
    async () => {
        if (scrollManager.isZooming.value) return;
        scrollManager.isZooming.value = true;

        const targetIndex = scrollManager.currentImageIndex.value;
        await nextTick();

        // 缩放后保持当前页在视口顶部
        scrollManager.scrollToImageInstant(targetIndex);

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
const currentIndex = computed(() =>
    isScrollMode.value ? scrollManager.currentImageIndex.value : currentPage.value,
);

// 总页数：翻页模式用页数，瀑布流用图片数
const totalUnits = computed(() =>
    isScrollMode.value ? props.images.length : layout.pageCount.value,
);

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
    scrollManager.goToPrevPage(() => {
        triggerLazyLoad();
    });
}

function handleNextPage() {
    if (!isScrollMode.value) {
        goToPage(currentPage.value + 1);
        return;
    }
    scrollManager.goToNextPage(props.images.length, () => {
        triggerLazyLoad();
    });
}

// 翻页模式下切页
function goToPage(page: number) {
    const max = Math.max(0, layout.pageCount.value - 1);
    const target = Math.max(0, Math.min(max, page));
    if (target === currentPage.value) return;
    currentPage.value = target;
    emit('image-change', layout.pages.value[target]?.[0] ?? 0);
    // 预加载目标页附近的图片
    const firstImage = layout.pages.value[target]?.[0] ?? 0;
    imageLoader.preloadRange(firstImage, props.preloadCount, props.images.length, true);
}

// 跳转到指定页（工具栏传入的是图片索引，需换算）
async function handleJumpToPage(index: number) {
    if (!isScrollMode.value) {
        goToPage(pageOfImage(index));
        return;
    }
    if (isDev) console.log('[懒加载触发] 跳转到页面', index);
    await scrollManager.scrollToImage(index);
    // 跳转后立即触发懒加载
    setTimeout(() => {
        triggerLazyLoad();
    }, 100);
}

function handleScroll() {
    const newIndex = scrollManager.handleScroll(props.zoomMode, props.customZoom);
    if (newIndex !== null) {
        emit('image-change', newIndex);
    }

    // 清除之前的定时器
    if (scrollEndTimer.value !== null) {
        clearTimeout(scrollEndTimer.value);
    }

    // 设置新的定时器，滚动停止 300ms 后触发懒加载
    scrollEndTimer.value = window.setTimeout(() => {
        triggerLazyLoad();
        scrollEndTimer.value = null;
    }, 300);
}

function handleImageLoad(_index: number) {
    // 图片加载完成
}

function handleImageError(index: number) {
    console.error(`图片 ${index} 加载错误`);
}

async function restoreProgress() {
    const result = await scrollManager.restoreProgress(
        async (index) => {
            // 触发预加载（后台异步执行），并等待目标图片加载完成
            imageLoader.preloadRange(index, props.preloadCount, props.images.length, true);
            await imageLoader.waitForImage(index, props.images.length);
        }
    );

    if (result?.zoomMode && result.customZoom !== undefined) {
        emit('restore-zoom', result.zoomMode, result.customZoom);
    }

    // 翻页模式下把恢复的图片索引换算到对应页
    if (!isScrollMode.value) {
        currentPage.value = pageOfImage(scrollManager.currentImageIndex.value);
    }
}

// 键盘事件
function handleKeyDown(event: KeyboardEvent) {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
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
            handleJumpToPage(Math.max(0, props.images.length - 1));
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

    // 触发预加载（后台异步执行）
    imageLoader.preloadRange(0, props.preloadCount, props.images.length, true);

    // 等待第一张图片加载完成
    await waitFirstImage(props.images.length);

    isLoading.value = false;
    await restoreProgress();
    await nextTick();

    // 容器此时已挂载，重建 observer 以绑定正确的滚动 root（仅瀑布流需要）
    if (isScrollMode.value) {
        scrollManager.refreshObserver();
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
    
    if (scrollEndTimer.value !== null) {
        clearTimeout(scrollEndTimer.value);
        scrollEndTimer.value = null;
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

/* 翻页模式容器：占满视口，单页居中 */
.paged-container {
    width: 100%;
    height: 100%;
    margin: 0 auto;
    display: flex;
    align-items: center;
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
