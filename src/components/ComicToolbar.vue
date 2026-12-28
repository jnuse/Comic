<template>
    <div class="floating-toolbar">
        <!-- 翻页控制 -->
        <button class="toolbar-btn" data-action="prev-page" @click="$emit('prev-page')" :disabled="currentPage <= 0" title="上一页 (↑)">
            <Icon name="chevron-up" :size="18" />
        </button>

        <!-- 进度显示/编辑 -->
        <div class="progress-info" v-if="!isEditingPage" @click="startEditPage" title="点击跳转到指定页">
            {{ currentPage + 1 }} / {{ totalPages }}
        </div>
        <div class="page-editor" v-else>
            <input 
                ref="pageInputRef"
                type="number" 
                v-model.number="editPageNumber" 
                :min="1" 
                :max="totalPages"
                @keydown.enter="confirmPageJump"
                @keydown.escape="cancelEditPage"
                @blur="confirmPageJump"
                class="page-input"
            />
            <span class="page-total">/ {{ totalPages }}</span>
        </div>

        <!-- 下一页 -->
        <button class="toolbar-btn" data-action="next-page" @click="$emit('next-page')" :disabled="currentPage >= totalPages - 1" title="下一页 (↓)">
            <Icon name="chevron-down" :size="18" />
        </button>

        <!-- 书签按钮 -->
        <button class="toolbar-btn" data-action="toggle-bookmark" :class="{ active: isBookmarked }" @click="$emit('toggle-bookmark')"
            :title="isBookmarked ? '已添加书签' : '添加书签'">
            <Icon name="bookmark" :size="18" :class="{ 'is-filled': isBookmarked }" />
        </button>

        <!-- 缩放控制 -->
        <div class="zoom-controls">
            <button class="toolbar-btn" data-action="zoom-out" @click="$emit('zoom-out')" title="缩小">
                <Icon name="minus" :size="18" />
            </button>
            <span class="zoom-value">{{ Math.round(zoomLevel) }}%</span>
            <button class="toolbar-btn" data-action="zoom-in" @click="$emit('zoom-in')" title="放大">
                <Icon name="plus" :size="18" />
            </button>
        </div>

        <!-- 全屏切换按钮 -->
        <button class="toolbar-btn" data-action="toggle-fullscreen" @click="$emit('toggle-fullscreen')" :title="isFullscreen ? '嵌入模式' : '全屏模式'">
            <Icon :name="isFullscreen ? 'minimize' : 'maximize'" :size="18" />
        </button>

        <!-- 返回按钮 -->
        <button class="toolbar-btn" data-action="close" @click="$emit('close')" title="关闭漫画">
            <Icon name="x" :size="18" />
        </button>
    </div>
</template>

<script setup lang="ts">
import { ref, nextTick } from 'vue';
import Icon from './Icon.vue';

const props = defineProps<{
    currentPage: number;
    totalPages: number;
    isBookmarked: boolean;
    zoomLevel: number;
    isFullscreen: boolean;
}>();

const emit = defineEmits<{
    (e: 'prev-page'): void;
    (e: 'next-page'): void;
    (e: 'toggle-bookmark'): void;
    (e: 'zoom-in'): void;
    (e: 'zoom-out'): void;
    (e: 'toggle-fullscreen'): void;
    (e: 'close'): void;
    (e: 'jump-to-page', page: number): void;
}>();

const pageInputRef = ref<HTMLInputElement | null>(null);
const isEditingPage = ref(false);
const editPageNumber = ref(1);

async function startEditPage() {
    editPageNumber.value = props.currentPage + 1;
    isEditingPage.value = true;
    await nextTick();
    pageInputRef.value?.focus();
    pageInputRef.value?.select();
}

function confirmPageJump() {
    if (!isEditingPage.value) return;
    
    const targetPage = Math.max(1, Math.min(props.totalPages, editPageNumber.value || 1));
    isEditingPage.value = false;

    // 主动让出焦点：否则 input 卸载后焦点丢失到 body 之前，
    // 方向键会继续被输入框相关逻辑吞掉，表现为"按上下键没反应"
    pageInputRef.value?.blur();
    (document.activeElement as HTMLElement | null)?.blur?.();

    if (targetPage !== props.currentPage + 1) {
        emit('jump-to-page', targetPage - 1);
    }
}

function cancelEditPage() {
    isEditingPage.value = false;
    pageInputRef.value?.blur();
    (document.activeElement as HTMLElement | null)?.blur?.();
}
</script>

<style scoped>
.floating-toolbar {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: var(--ui-gap);
    padding: 8px 16px;
    background-color: var(--toolbar-bg);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-full);
    box-shadow: var(--shadow-md);
    backdrop-filter: blur(18px) saturate(1.4);
    -webkit-backdrop-filter: blur(18px) saturate(1.4);
    z-index: 50;
    /*
     * 窄窗口保护：
     * translateX(-50%) 居中后若内容比视口宽，左侧会溢出到屏幕外且无法滚动。
     * 限制最大宽度并允许内部收缩，小屏时自动收紧间距。
     */
    max-width: calc(100vw - 24px);
    box-sizing: border-box;
    flex-wrap: nowrap;
}

@media (max-width: 720px) {
    .floating-toolbar {
        gap: 6px;
        padding: 6px 10px;
        bottom: 12px;
    }

    .floating-toolbar .toolbar-btn {
        width: 30px;
        height: 30px;
        font-size: 15px;
    }
}

.progress-info {
    font-size: 14px;
    font-weight: 500;
    min-width: 60px;
    text-align: center;
    cursor: pointer;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    transition: background-color 0.15s;
}

.progress-info:hover {
    background-color: var(--hover-bg);
}

.page-editor {
    display: flex;
    align-items: center;
    gap: 4px;
}

.page-input {
    width: 50px;
    padding: 4px 6px;
    border: 1px solid var(--primary-color);
    border-radius: var(--radius-sm);
    background-color: var(--input-bg);
    color: var(--text-color);
    font-size: 14px;
    font-weight: 500;
    text-align: center;
    outline: none;
}

.page-input::-webkit-inner-spin-button,
.page-input::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
}

.page-input[type=number] {
    -moz-appearance: textfield;
}

.page-total {
    font-size: 14px;
    font-weight: 500;
}

.toolbar-btn {
    width: 36px;
    height: 36px;
    border: none;
    background-color: transparent;
    border-radius: var(--radius-sm);
    cursor: pointer;
    color: var(--text-color);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background-color 0.15s, color 0.15s;
}

.toolbar-btn:hover {
    background-color: var(--hover-bg);
}

.toolbar-btn:disabled {
    opacity: 0.3;
    cursor: not-allowed;
}

.toolbar-btn:disabled:hover {
    background-color: transparent;
}

.toolbar-btn.active {
    background-color: var(--primary-bg);
    color: var(--primary-color);
}

/* 已加书签：图标实心填充，配合主色更醒目 */
.toolbar-btn.active :deep(.icon) {
    fill: currentColor;
}

.zoom-controls {
    display: flex;
    align-items: center;
    gap: 4px;
}

.zoom-value {
    font-size: 12px;
    min-width: 40px;
    text-align: center;
}
</style>
