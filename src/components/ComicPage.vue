<template>
    <div
        class="comic-page"
        :class="{ 'is-grid': isGrid, 'rtl': isRightToLeft, 'is-paged': isPaged }"
        :data-page-index="pageIndex"
    >
        <div
            v-for="imageIndex in pageImages"
            :key="images[imageIndex].path"
            class="page-cell"
            :data-image-index="imageIndex"
        >
            <ComicImage
                :image="images[imageIndex]"
                :index="imageIndex"
                :total-images="images.length"
                :image-src="loadedImages[imageIndex]"
                :is-bookmarked="bookmarked[imageIndex] === true"
                :aspect-ratio-style="aspectRatioStyle"
                :zoom-mode="zoomMode"
                :fill="isGrid"
                @load="$emit('image-load', imageIndex)"
                @error="$emit('image-error', imageIndex)"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import type { ImageInfo, ZoomMode } from '../types';
import ComicImage from './ComicImage.vue';

defineProps<{
    images: ImageInfo[];
    /** 本页包含的图片索引 */
    pageImages: number[];
    pageIndex: number;
    loadedImages: Record<number, string>;
    bookmarked: Record<number, boolean>;
    aspectRatioStyle: Record<string, any>;
    zoomMode: ZoomMode;
    /** 是否多图网格 */
    isGrid: boolean;
    /** 是否从右到左（日漫） */
    isRightToLeft: boolean;
    /** 是否为翻页模式的整页视图 */
    isPaged: boolean;
}>();

defineEmits<{
    (e: 'image-load', index: number): void;
    (e: 'image-error', index: number): void;
}>();
</script>

<style scoped>
.comic-page {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
}

/* ============ 网格模式（日漫/国漫 多图拼页） ============ */
.comic-page.is-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 2px;
    align-items: stretch;
}

/* 日漫：从右到左填充网格（2 列时第 1 张在右） */
.comic-page.is-grid.rtl {
    direction: rtl;
}

/* rtl 下图片本身不镜像 */
.comic-page.is-grid.rtl :deep(.comic-image) {
    direction: ltr;
}

.page-cell {
    position: relative;
    width: 100%;
    min-width: 0;
    display: flex;
}

/* 网格单元格：高度用网格行高确定，避免图片/占位符切换引起跳动 */
.comic-page.is-grid .page-cell {
    min-height: 0;
    min-width: 0;
}

/* 瀑布流网格：用固定比例的格子保证高度稳定，图片 contain 不变形 */
.comic-page.is-grid:not(.is-paged) .page-cell {
    aspect-ratio: 3 / 4;
}

.comic-page.is-grid:not(.is-paged) .page-cell :deep(.image-wrapper) {
    height: 100%;
}

/* ============ 翻页模式的整页视图 ============ */
.comic-page.is-paged {
    height: 100%;
    justify-content: center;
}

.comic-page.is-paged.is-grid {
    height: 100%;
}

.comic-page.is-paged.is-grid .page-cell {
    height: 100%;
    aspect-ratio: auto;
    min-height: 0;
}
</style>
