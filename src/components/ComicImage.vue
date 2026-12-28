<template>
    <div
        ref="wrapperRef"
        class="image-wrapper"
        :class="{ 'is-fill': fill }"
        :data-index="index"
        :style="wrapperStyle"
    >
        <img
            v-if="imageSrc"
            :src="imageSrc"
            :alt="image.name"
            class="comic-image"
            decoding="async"
            @load="handleLoad"
            @error="handleError"
        />
        <div v-else class="image-placeholder">
            <span>{{ index + 1 }} / {{ totalImages }}</span>
            <span class="image-name">{{ image.name }}</span>
        </div>

        <!-- 书签指示器 -->
        <div v-if="isBookmarked" class="bookmark-indicator" title="已添加书签">
            <Icon name="bookmark" :size="16" class="is-filled" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import type { ImageInfo, ZoomMode } from '../types';
import Icon from './Icon.vue';

const isDev = import.meta.env.DEV;

const props = defineProps<{
    image: ImageInfo;
    index: number;
    totalImages: number;
    imageSrc: string | undefined;
    isBookmarked: boolean;
    aspectRatioStyle: Record<string, any>;
    zoomMode: ZoomMode;
    /** 填充模式：尺寸完全由外部容器决定（网格 / 翻页视图使用） */
    fill?: boolean;
    /** 网格中的格子位置，仅用于占位符样式 */
    slotPosition?: string;
}>();

// 兜底比例（尺寸获取失败时使用），保证占位符与图片的盒子一致
const FALLBACK_RATIO = '2 / 3';

/**
 * wrapper 是该图片唯一的尺寸来源。
 * 图片与占位符都绝对定位铺满 wrapper，因此两者尺寸永远相同，
 * 加载完成 / 被淘汰都不会改变内容高度，滚动条不会跳动。
 * fill 模式下全交给外部容器决定尺寸。
 */
const wrapperStyle = computed<Record<string, any>>(() => {
    if (props.fill) return {};

    const w = props.image.width;
    const h = props.image.height;
    const hasSize = !!(w && h);

    switch (props.zoomMode) {
        // 适应高度：高度固定为视口高，宽度由真实比例推出
        case 'fit-height':
            return {
                height: '100vh',
                maxWidth: '100%',
                aspectRatio: hasSize ? `${w} / ${h}` : FALLBACK_RATIO,
            };

        // 原始尺寸：用真实像素尺寸作为盒子尺寸
        case 'original':
            return hasSize
                ? { width: `${w}px`, height: `${h}px` }
                : { width: '100%', aspectRatio: FALLBACK_RATIO };

        // 适应宽度 / 自定义：宽度撑满容器，高度由比例决定
        default: {
            const preset = props.aspectRatioStyle?.aspectRatio;
            if (typeof preset === 'string' && preset) {
                return { width: '100%', aspectRatio: preset };
            }
            return {
                width: '100%',
                aspectRatio: hasSize ? `${w} / ${h}` : FALLBACK_RATIO,
            };
        }
    }
});

const emit = defineEmits<{
    (e: 'load', index: number): void;
    (e: 'error', index: number): void;
}>();

const wrapperRef = ref<HTMLElement | null>(null);

defineExpose({
    $el: wrapperRef
});

function handleLoad() {
    if (isDev) console.log(`[性能-渲染] 图片 ${props.index} 渲染完成`);
    emit('load', props.index);
}

function handleError() {
    console.error(`图片 ${props.index} 加载失败`);
    emit('error', props.index);
}
</script>

<style scoped>
/* 盒子尺寸只由内联样式决定，这里不设置 width/height */
.image-wrapper {
    position: relative;
    margin: 0 auto;
    flex: 0 0 auto;
    overflow: hidden;
    display: block;
}

/* 填充模式：尺寸完全由外部容器（网格单元格 / 翻页视图）决定 */
.image-wrapper.is-fill {
    width: 100%;
    height: 100%;
    margin: 0;
}

/* 图片与占位符都铺满 wrapper，互不影响布局 */
.comic-image,
.image-placeholder {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}

.comic-image {
    object-fit: contain;
    display: block;
}

.image-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background-color: var(--placeholder-bg);
    color: var(--text-muted);
    overflow: hidden;
}

.image-name {
    font-size: 12px;
    margin-top: 8px;
    opacity: 0.6;
    max-width: 90%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bookmark-indicator {
    position: absolute;
    top: 10px;
    right: 10px;
    font-size: 24px;
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.3));
    z-index: 1;
}
</style>
