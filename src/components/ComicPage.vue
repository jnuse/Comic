<template>
    <div
        class="comic-page"
        :class="{ 'is-grid': isGrid, 'rtl': isRightToLeft, 'is-paged': isPaged }"
        :style="pageStyle"
        :data-page-index="pageIndex"
        :data-index="anchorIndex"
    >
        <!-- 网格模式：按行组织，行内两格按图片比例分配宽度，向中线聚拢 -->
        <template v-if="isGrid">
            <div
                v-for="(row, rowIndex) in rows"
                :key="rowIndex"
                class="grid-row"
                :style="row.style"
            >
                <div
                    v-for="cell in row.cells"
                    :key="cell.imageIndex"
                    class="page-cell"
                    :style="cell.style"
                    :data-image-index="cell.imageIndex"
                >
                    <ComicImage
                        :image="images[cell.imageIndex]"
                        :index="cell.imageIndex"
                        :total-images="images.length"
                        :image-src="loadedImages[cell.imageIndex]"
                        :is-bookmarked="bookmarked[cell.imageIndex] === true"
                        :aspect-ratio-style="aspectRatioStyle"
                        :zoom-mode="zoomMode"
                        :fill="true"
                        @load="$emit('image-load', cell.imageIndex)"
                        @error="$emit('image-error', cell.imageIndex)"
                    />
                </div>
            </div>
        </template>

        <!-- 单图模式 -->
        <template v-else>
            <div
                v-for="imageIndex in pageImages"
                :key="images[imageIndex].path"
                class="page-cell is-single"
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
                    @load="$emit('image-load', imageIndex)"
                    @error="$emit('image-error', imageIndex)"
                />
            </div>
        </template>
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

// 该页/该组用于滚动定位的锚点图片索引（IntersectionObserver 依赖 data-index）
const anchorIndex = computed(() => props.pageImages[0] ?? 0);

// 取图片真实宽高比（无尺寸信息时用兜底）
function ratioOf(imageIndex: number): number {
    const img = props.images[imageIndex];
    if (img?.width && img?.height) return img.width / img.height;
    return 2 / 3;
}

// 指定比例字符串转数值（auto 返回 null 表示按图片真实比例）
function presetRatio(): number | null {
    if (props.gridRatio === 'auto') return null;
    const [w, h] = props.gridRatio.split(':').map(Number);
    return w && h ? w / h : null;
}

/**
 * 按行分组，每行最多 2 格。
 * 行内两格用同一高度（由较宽的图片决定），宽度按各自比例分配，
 * 因此两列内容在中线紧贴，而不是各自在等宽格子里居中留白。
 */
const rows = computed(() => {
    if (!props.isGrid) return [];

    const fixed = presetRatio();
    const total = props.pageImages.length;
    const result: { style: Record<string, any>; cells: { imageIndex: number; style: Record<string, any> }[] }[] = [];

    for (let i = 0; i < total; i += 2) {
        const leftIndex = props.pageImages[i];
        const rightIndex = props.pageImages[i + 1];

        const leftRatio = fixed ?? ratioOf(leftIndex);
        const rightRatio = rightIndex !== undefined ? (fixed ?? ratioOf(rightIndex)) : leftRatio;

        // 单张占满整行：行比例即该图比例
        if (rightIndex === undefined) {
            result.push({
                style: { aspectRatio: `${leftRatio}` },
                cells: [
                    {
                        imageIndex: leftIndex,
                        style: { flex: '1 1 100%' },
                    },
                ],
            });
            continue;
        }

        /*
         * 两格等高、宽度按各自比例分配。
         * 设行高 H，则左宽 = H*L、右宽 = H*R，两者之和 = 行宽 W，
         * 推出 W / H = L + R，所以行的宽高比应等于两比例之和。
         * 这样两格都能完整显示且无留白，内容紧贴中线。
         */
        const sum = leftRatio + rightRatio;
        result.push({
            style: { aspectRatio: `${sum}` },
            cells: [
                {
                    imageIndex: leftIndex,
                    style: { flex: `0 0 ${(leftRatio / sum) * 100}%` },
                },
                {
                    imageIndex: rightIndex,
                    style: { flex: `0 0 ${(rightRatio / sum) * 100}%` },
                },
            ],
        });
    }

    return result;
});

// 翻页模式：容器占满视口，内容整体垂直居中。
// 行高仍由每行的 aspect-ratio 决定（行间 gap 为 0，上下紧贴），
// 因此不使用 gridTemplateRows 拉伸，避免破坏内容比例。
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
    align-items: stretch;   /* 不居中收缩，避免单图出现左右留白 */
    gap: 0;                 /* 单图之间也不留纵向间隙 */
}

/*
 * 网格模式：纵向排列若干行，每行内部用 flex 排两格。
 * 行的 aspect-ratio 决定行高，格子的 flex-basis 按图片比例分配宽度，
 * 两格宽度之和恰为行宽，内容自然在中线贴合。
 */
.comic-page.is-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 0;                 /* 行与行之间不留任何间隙 */
    align-items: start;
    width: 100%;
}

.grid-row {
    display: flex;
    width: 100%;
    min-width: 0;
    gap: 0;
}

/* 日漫：从右到左 */
.comic-page.is-grid.rtl .grid-row {
    flex-direction: row-reverse;
}

.page-cell {
    position: relative;
    min-width: 0;
    min-height: 0;
    display: flex;
    overflow: hidden;
}

.grid-row .page-cell {
    height: 100%;
}

/* 非网格时（单图）：让 ComicImage 自己决定盒子 */
.page-cell.is-single {
    display: block;
    width: 100%;
}

/* 翻页模式：整页铺满视口 */
.comic-page.is-paged {
    height: 100%;
    justify-content: center;
}

.comic-page.is-paged .grid-row {
    height: 100%;
}

/*
 * 单图翻页：不使用 fill，尺寸由 ComicImage 按 zoomMode 决定。
 * 因此这里不能强制 height:100%，否则 fit-width 会被拉满、original 会被压缩。
 * 内容整体在容器内垂直居中，超大图由 .paged-container 的 overflow 处理。
 */
.comic-page.is-paged .page-cell.is-single {
    height: auto;
    flex: 0 0 auto;
}
</style>
