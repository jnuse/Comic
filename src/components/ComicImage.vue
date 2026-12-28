<template>
    <div ref="wrapperRef" class="image-wrapper" :class="sizeClass" :data-index="index" :style="wrapperStyle">
        <img
            v-if="imageSrc"
            :src="imageSrc"
            :alt="image.name"
            class="comic-image"
            :class="sizeClass"
            decoding="async"
            loading="lazy"
            @load="handleLoad"
            @error="handleError"
        />
        <div v-else class="image-placeholder">
            <span>{{ index + 1 }} / {{ totalImages }}</span>
            <span class="image-name">{{ image.name }}</span>
        </div>

        <!-- 书签指示器 -->
        <div v-if="isBookmarked" class="bookmark-indicator" title="已添加书签">
            🔖
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import type { ImageInfo, ZoomMode } from '../types';

const isDev = import.meta.env.DEV;

const props = defineProps<{
    image: ImageInfo;
    index: number;
    totalImages: number;
    imageSrc: string | undefined;
    isBookmarked: boolean;
    aspectRatioStyle: Record<string, any>;
    zoomMode: ZoomMode;
}>();

/**
 * 统一的占位尺寸：无论图片是否加载完成，wrapper 都保持同一宽高比，
 * 避免「占位用真实比例、加载后变成用户比例」导致的布局跳动。
 * fit-height / original 模式由图片自身尺寸决定高度，不锁定比例。
 */
const wrapperStyle = computed<Record<string, any>>(() => {
    if (props.zoomMode === 'fit-height' || props.zoomMode === 'original') {
        return {};
    }

    // 用户显式指定比例优先
    const preset = props.aspectRatioStyle?.aspectRatio;
    if (typeof preset === 'string' && preset) {
        return { aspectRatio: preset };
    }

    // auto：用图片真实尺寸预留空间
    if (props.image.width && props.image.height) {
        return { aspectRatio: `${props.image.width} / ${props.image.height}` };
    }

    return {};
});

// fit-height / original 下不拉伸图片，保持自身尺寸
const sizeClass = computed(() => {
    if (props.zoomMode === 'fit-height') return 'is-fit-height';
    if (props.zoomMode === 'original') return 'is-original';
    return '';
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
.image-wrapper {
    position: relative;
    width: 100%;
    display: flex;
    justify-content: center;
    align-items: center;
    overflow: hidden;
}

/* fit-height / original：宽度由图片自身决定，不能撑满父容器 */
.image-wrapper.is-fit-height,
.image-wrapper.is-original {
    width: auto;
}

.comic-image {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
}

/* fit-height：高度撑满视口，宽度自适应，不拉伸 */
.comic-image.is-fit-height {
    width: auto;
    height: 100vh;
    max-width: none;
    max-height: none;
    object-fit: contain;
}

/* original：按图片原始尺寸显示，允许超出 */
.comic-image.is-original {
    width: auto;
    height: auto;
    max-width: none;
    max-height: none;
}

.image-placeholder {
    width: 100%;
    height: 100%;
    min-height: 200px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background-color: var(--placeholder-bg);
    color: var(--text-muted);
}

/* auto 宽度下给占位符一个可用宽度，避免塔成 0 */
.image-wrapper.is-fit-height .image-placeholder,
.image-wrapper.is-original .image-placeholder {
    width: 60vw;
    min-width: 320px;
}

.image-name {
    font-size: 12px;
    margin-top: 8px;
    opacity: 0.6;
}

.bookmark-indicator {
    position: absolute;
    top: 10px;
    right: 10px;
    font-size: 24px;
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.3));
}
</style>
