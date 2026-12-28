<template>
    <svg
        class="icon"
        :width="size"
        :height="size"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        :stroke-width="strokeWidth"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
    >
        <path v-for="(d, i) in shape.p ?? []" :key="i" :d="d" />
        <circle
            v-for="(c, i) in shape.c ?? []"
            :key="`c${i}`"
            :cx="c[0]"
            :cy="c[1]"
            :r="c[2]"
        />
        <rect
            v-for="(r, i) in shape.r ?? []"
            :key="`r${i}`"
            :x="r[0]"
            :y="r[1]"
            :width="r[2]"
            :height="r[3]"
            :rx="r[4] ?? 0"
        />
    </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ICONS, type IconName } from './icons';

/**
 * 线性图标组件。
 *
 * 用内联 SVG 而非 emoji 的原因：
 * - emoji 是彩色字体，无法跟随主题变色，深色主题下与背景冲突
 * - 各平台 emoji 画风差异大（Windows / macOS / Linux 完全不同）
 * - 缺少 emoji 字体的环境会显示成方框
 * - 不同 emoji 的视觉重量与基线不一致，并排时参差不齐
 *
 * 图标数据来自 Lucide（ISC License）。
 */

const props = withDefaults(
    defineProps<{
        name: IconName;
        /** 边长（px） */
        size?: number | string;
        /** 描边粗细；不传则用 1.75，可通过 CSS --icon-stroke 覆盖 */
        strokeWidth?: number;
    }>(),
    { size: 18, strokeWidth: 0 },
);

const shape = computed(() => ICONS[props.name] ?? ICONS.circle);

/** 未显式指定时用 CSS 变量，便于各风格微调描边粗细 */
const strokeWidth = computed(
    () => props.strokeWidth || 'var(--icon-stroke, 1.75)',
);
</script>

<style scoped>
.icon {
    display: block;
    flex: 0 0 auto;
    overflow: visible;
}
</style>
