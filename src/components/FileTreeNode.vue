<template>
    <div class="tree-node">
        <div
            class="node-content"
            :class="{
                'is-directory': node.isDirectory,
                'is-comic': node.isComic,
                'is-zip': node.isZip,
                'is-root': isRoot,
                'is-active': isActive,
            }"
            @click="handleClick"
            @contextmenu.prevent="handleContextMenu">
            <!-- 展开/折叠图标 -->
            <span v-if="node.isDirectory && node.children && node.children.length > 0" class="expand-icon"
                @click.stop="$emit('toggle', node)">
                <Icon :name="isExpanded ? 'chevron-down' : 'chevron-right'" :size="12" />
            </span>
            <span v-else-if="node.isDirectory" class="expand-icon"
                @click.stop="$emit('toggle', node)">
                <Icon :name="isExpanded ? 'chevron-down' : 'chevron-right'" :size="12" />
            </span>
            <span v-else class="expand-icon-placeholder"></span>

            <!-- 图标 -->
            <span class="node-icon">
                <Icon :name="nodeIcon" :size="15" />
            </span>

            <!-- 名称 -->
            <span class="node-name">{{ node.name }}</span>

            <!-- 图片数量 -->
            <span v-if="node.isComic && node.imageCount > 0" class="image-count">
                ({{ node.imageCount }}张)
            </span>
        </div>

        <!-- 右键菜单 -->
        <div v-if="showContextMenu" class="context-menu" :style="contextMenuStyle" @click.stop>
            <div class="context-menu-item" @click="handleRemoveClick">
                <span class="menu-icon"><Icon name="trash" :size="14" /></span>
                <span>移除此文件夹</span>
            </div>
        </div>

        <!-- 子节点 -->
        <div v-if="isExpanded && node.children" class="node-children">
            <FileTreeNode
                v-for="child in node.children"
                :key="child.path"
                :node="child"
                :expanded-paths="expandedPaths"
                :current-comic-path="currentComicPath"
                :is-root="false"
                @toggle="$emit('toggle', $event)"
                @select="$emit('select', $event)"
                @remove="$emit('remove', $event)" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue';
import type { FileNode } from '../types';
import Icon from './Icon.vue';
import type { IconName } from './icons';

const props = defineProps<{
    node: FileNode;
    expandedPaths: Set<string>;
    currentComicPath?: string;
    isRoot?: boolean;
}>();

const emit = defineEmits<{
    (e: 'toggle', node: FileNode): void;
    (e: 'select', node: FileNode): void;
    (e: 'remove', path: string): void;
}>();

const isExpanded = computed(() => props.expandedPaths.has(props.node.path));
const isActive = computed(() => props.currentComicPath === props.node.path);
const showContextMenu = ref(false);
const contextMenuStyle = ref({});

// 判断是否为顶层目录节点（虚拟根节点的直接子节点）
const isTopLevelDirectory = computed(() => {
    return !props.isRoot && props.node.isDirectory && props.node.path !== '__root__';
});

// 节点图标：根 / 压缩包 / 漫画 / 目录 / 普通文件
const nodeIcon = computed<IconName>(() => {
    if (props.isRoot) return 'layers';
    if (props.node.isZip) return 'package';
    if (props.node.isComic) return 'book';
    if (props.node.isDirectory) return 'folder';
    return 'file-text';
});

function handleClick() {
    // 关闭右键菜单
    showContextMenu.value = false;

    // 目录节点：既可展开，也允许同时是漫画时打开
    if (props.node.isDirectory) {
        emit('toggle', props.node);
        if (props.node.isComic) {
            emit('select', props.node);
        }
    } else if (props.node.isComic) {
        emit('select', props.node);
    }
}
function handleContextMenu(event: MouseEvent) {
    // 只有顶层目录节点才显示右键菜单
    if (!isTopLevelDirectory.value) {
        return;
    }
    
    showContextMenu.value = true;
    contextMenuStyle.value = {
        left: `${event.offsetX}px`,
        top: `${event.offsetY}px`,
    };
}

function handleRemoveClick() {
    showContextMenu.value = false;
    emit('remove', props.node.path);
}

function handleClickOutside() {
    showContextMenu.value = false;
}

onMounted(() => {
    document.addEventListener('click', handleClickOutside);
});

onUnmounted(() => {
    document.removeEventListener('click', handleClickOutside);
});
</script>

<style scoped>
.tree-node {
    line-height: 1.8;
    position: relative;
}

.node-content {
    display: flex;
    align-items: center;
    padding: 2px 8px;
    cursor: pointer;
    border-radius: var(--radius-sm);
    transition: background-color 0.15s;
}

.node-content:hover {
    background-color: var(--hover-bg);
}

.node-content.is-comic:hover {
    background-color: var(--primary-bg);
}

.node-content.is-active {
    background: linear-gradient(90deg, rgba(59, 130, 246, 0.2) 0%, rgba(59, 130, 246, 0.1) 100%);
    border-left: 3px solid var(--primary-color);
    padding-left: 5px;
    /* 用主题色而非写死值：深色主题下 #3b82f6 在深底上对比度仅 3.4 */
    color: var(--primary-color);
    font-weight: 600;
}

.node-content.is-active:hover {
    background: linear-gradient(90deg, rgba(59, 130, 246, 0.3) 0%, rgba(59, 130, 246, 0.15) 100%);
}

.node-content.is-active .image-count {
    color: #3b82f6;
    opacity: 0.8;
}

.node-content.is-root {
    font-weight: 600;
    color: var(--text-color);
    background-color: var(--item-bg);
    padding: 6px 8px;
    margin-bottom: 4px;
}

.expand-icon {
    width: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 0.6;
    flex-shrink: 0;
    color: var(--text-muted);
}

.expand-icon:hover {
    opacity: 1;
}

.expand-icon-placeholder {
    width: 16px;
    flex-shrink: 0;
}

.node-icon {
    margin-right: 6px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    /* 图标弱化，让文件名成为视觉主体 */
    color: var(--text-muted);
}

/* 选中项与压缩包保持各自的语义色 */
.node-content.is-active .node-icon {
    color: var(--primary-color);
}

.node-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.image-count {
    margin-left: 8px;
    font-size: 12px;
    color: var(--text-muted);
    flex-shrink: 0;
}

.node-children {
    margin-left: 16px;
}

/* 漫画节点特殊样式 */
.node-content.is-comic {
    color: var(--primary-color);
}

.node-content.is-zip {
    color: var(--accent-color);
}

/* 右键菜单 */
.context-menu {
    position: absolute;
    background-color: var(--bg-color);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    padding: 4px;
    z-index: 1000;
    min-width: 150px;
}

.context-menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    cursor: pointer;
    border-radius: var(--radius-sm);
    transition: background-color 0.15s;
    font-size: 13px;
}

.context-menu-item:hover {
    background-color: var(--hover-bg);
}

.menu-icon {
    font-size: 14px;
    flex-shrink: 0;
}
</style>
