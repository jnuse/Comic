<template>
    <div
        class="comic-page"
        :class="{ 'is-grid': isGrid, 'rtl': isRightToLeft, 'is-paged': isPaged }"
        :style="pageStyle"
        :data-page-index="pageIndex"
    >
        <div
            v-for="imageIndex in pageImages"
            :key="images[imageIndex].path"
            class="page-cell"
            :style="cellStyle"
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
                :fill="useFill"
                @load="$emit('image-load', imageIndex)"
                @error="$emit('image-error', imageIndex)"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ImageInfo, ZoomMode, GridRatio } from '../types';
import ComicImage from './ComicImage.vue';

const props = defineProps<{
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
    /** 网格单元格比例 */
    gridRatio: GridRatio;
}>();

defineEmits<{
    (e: 'image-load', index: number): void;
    (e: 'image-error', index: number): void;
}>();

// 网格模式下始终让 ComicImage 填充格子（格子本身保证有确定比例）
// 网格模式，或翻页模式的整页视图：都由外部格子决定尺寸
const useFill = computed(() => props.isGrid || props.isPaged);

/**
 * 网格格子比例：
 * - 指定比例时直接使用
 * - auto 时用该格首图的真实尺寸，保证格子有确定高度，
 *   避免在 grid/flex 嵌套下高度塌陷成 0
 */
const cellStyle = computed<Record<string, any>>(() => {
    if (!props.isGrid) return {};

    if (props.gridRatio !== 'auto') {
        return { aspectRatio: props.gridRatio };
    }

    // auto：取本格第一张有尺寸的图片
    for (const imageIndex of props.pageImages) {
        const img = props.images[imageIndex];
        if (img?.width && img?.height) {
            return { aspectRatio: `${img.width} / ${img.height}` };
        }
    }
    // 都没有尺寸信息时用兜底比例，宁可留白也不要塌陷
    return { aspectRatio: '2 / 3' };
});

// 翻页模式下网格铺满视口高度
const pageStyle = computed<Record<string, any>>(() => {
    if (!props.isPaged) return {};
    return { height: '100%' };
});
</script>

<style scoped>
.comic-page {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
}

/* ============ 网格模式：固定 2 列（宽只分两份） ============ */
.comic-page.is-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 2px;
    align-items: start;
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
    min-height: 0;
    display: flex;
}

/* 非网格时（单图）：让 ComicImage 自己决定盒子 */
.comic-page:not(.is-grid) .page-cell {
    display: block;
}

/* 翻页模式：单图/网格都铺满视口 */
.comic-page.is-paged {
    height: 100%;
    justify-content: center;
}

.comic-page.is-paged .page-cell {
    height: 100%;
}

.comic-page.is-paged:not(.is-grid) .page-cell {
    height: 100%;
}
</style>
