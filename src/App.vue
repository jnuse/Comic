<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { open } from '@tauri-apps/plugin-dialog';
import FileTree from './components/FileTree.vue';
import ComicViewer from './components/ComicViewer.vue';
import ThemeToggle from './components/ThemeToggle.vue';
import BookmarksPanel from './components/BookmarksPanel.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import { useComicStore, useSettingsStore, useBookmarkStore } from './stores';
import { useErrorLog } from './composables/useErrorLog';
import type { FileNode, Bookmark } from './types';

// Stores
const comicStore = useComicStore();
const settingsStore = useSettingsStore();
const bookmarkStore = useBookmarkStore();
const errorLog = useErrorLog();
// 模板中直接使用解构后的响应式引用（否则拿到的是 ComputedRef 对象，恒为真值）
const errorList = errorLog.errors;
const hasErrors = errorLog.hasErrors;
// 错误面板折叠状态（正常使用时收起，避免遮挡内容）
const errorCollapsed = ref(false);

// 状态
const showBookmarks = ref(false);
const showSettings = ref(false);
const viewerRef = ref<InstanceType<typeof ComicViewer> | null>(null);
// 待跳转的书签页码（漫画打开后由 ComicViewer 消费）
const pendingJumpIndex = ref<number | null>(null);

// 计算属性
const settings = computed(() => settingsStore.settings);
const currentComic = computed(() => comicStore.currentComic);
const fileTrees = computed(() => comicStore.fileTrees);
const bookmarks = computed(() => bookmarkStore.bookmarks);
const isFullscreen = computed(() => settings.value.readerMode === 'fullscreen');
const hasComic = computed(() => currentComic.value !== null);

// 方法
async function selectFolder() {
  try {
    const selected = await open({
      directory: true,
      multiple: false,
      title: '选择漫画文件夹',
    });

    if (selected && typeof selected === 'string') {
      await comicStore.scanDirectory(selected);
    }
  } catch (e) {
    errorLog.report('选择文件夹', e);
  }
}

async function handleNodeSelect(node: FileNode) {
  if (!node.isComic) return;

  try {
    await comicStore.openComic(node.path, node.name, node.isZip);
  } catch (e) {
    errorLog.report('打开漫画', e, node.path);
  }
}

function handleRemoveTree(path: string) {
  comicStore.removeFileTree(path);
}

// 展开目录时按需扫描子节点
function handleNodeExpand(node: FileNode) {
  comicStore.loadChildren(node);
}

function handleCloseReader() {
  comicStore.clearComic();
}

function toggleFullscreen() {
  settingsStore.setReaderMode(isFullscreen.value ? 'embedded' : 'fullscreen');
}

function handleZoomIn() {
  const current = settings.value.customZoom;
  settingsStore.setCustomZoom(Math.min(500, current + 10));
  if (settings.value.zoomMode !== 'custom') {
    settingsStore.setZoomMode('custom');
  }
}

function handleZoomOut() {
  const current = settings.value.customZoom;
  settingsStore.setCustomZoom(Math.max(10, current - 10));
  if (settings.value.zoomMode !== 'custom') {
    settingsStore.setZoomMode('custom');
  }
}

function handleBookmarkSelect(bookmark: Bookmark) {
  // 待跳转页码交给 ComicViewer（ready 后执行）
  pendingJumpIndex.value = bookmark.imageIndex;

  // 如果是不同的漫画，需要先打开
  const sameComic = currentComic.value?.path === bookmark.comicPath;
  if (!sameComic) {
    const isZip = bookmark.comicPath.toLowerCase().endsWith('.zip') ||
      bookmark.comicPath.toLowerCase().endsWith('.cbz');

    comicStore.openComic(bookmark.comicPath, bookmark.comicName, isZip).catch((e) => {
      console.error('打开书签漫画失败:', e);
    });
  } else {
    // 同一本漫画：直接定位（若正在恢复中，ready 会再触发错误，直接用当前状态也行）
    applyPendingJump();
  }

  showBookmarks.value = false;
}

// 把待跳转页码交给当前 ComicViewer
function applyPendingJump() {
  if (pendingJumpIndex.value === null) return;
  const target = pendingJumpIndex.value;
  pendingJumpIndex.value = null;

  viewerRef.value?.scrollToImage(target);
}

// 处理 ready 事件：漫画就绪后再应用待跳转页码
function handleViewerReady() {
  applyPendingJump();
}

// 把错误信息复制到剪贴板，方便反馈
async function copyErrors() {
  const text = errorList.value
    .map((e) => {
      const t = new Date(e.time).toLocaleString();
      const d = e.detail ? `\n  详情: ${e.detail}` : '';
      return `[${t}] ${e.scope}: ${e.message}${d}`;
    })
    .join('\n');
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // 剪贴板不可用时退回选中提示
    window.prompt('复制以下错误信息：', text);
  }
}

function formatErrorTime(ts: number) {
  return new Date(ts).toLocaleTimeString();
}

// 初始化
onMounted(async () => {
  /*
   * 各步骤独立 try/catch：
   * 任何一步失败都不应阻断后续初始化，否则会表现为
   * "文件树为空 / 点漫画没反应"这类难以定位的症状。
   */
  try {
    await settingsStore.loadSettings();
  } catch (e) {
    errorLog.report('启动 · 加载设置', e);
  }

  try {
    await bookmarkStore.loadBookmarks();
  } catch (e) {
    errorLog.report('启动 · 加载书签', e);
  }

  try {
    // 清理已失效的进度与书签（漫画被删除或移动后不再保留其数据）
    await bookmarkStore.pruneOrphans();
  } catch (e) {
    errorLog.report('启动 · 清理孤儿数据', e);
  }

  try {
    await comicStore.loadSavedDirectories();
  } catch (e) {
    errorLog.report('启动 · 加载目录树', e);
  }
});
</script>

<template>
  <div class="app" :class="{ dark: settingsStore.isDark, 'is-fullscreen': isFullscreen && hasComic }">
    <!-- 错误提示（打包后的 exe 没有开发者工具，直接在界面展示） -->
    <div v-if="hasErrors" class="error-panel">
      <div class="error-header">
        <span class="error-title" @click="errorCollapsed = !errorCollapsed" style="cursor: pointer">
          {{ errorCollapsed ? '▶' : '▼' }} ⚠️ 出现问题（{{ errorList.length }}）
        </span>
        <div class="error-actions">
          <button class="error-btn" @click="copyErrors">复制</button>
          <button class="error-btn" @click="errorLog.clear()">清空</button>
        </div>
      </div>
      <div v-show="!errorCollapsed" class="error-list">
        <div v-for="err in errorList" :key="err.id" class="error-item">
          <div class="error-line">
            <span class="error-scope">{{ err.scope }}</span>
            <span class="error-time">{{ formatErrorTime(err.time) }}</span>
            <button class="error-dismiss" @click="errorLog.dismiss(err.id)">✕</button>
          </div>
          <div class="error-message">{{ err.message }}</div>
          <div v-if="err.detail" class="error-detail">{{ err.detail }}</div>
        </div>
      </div>
    </div>

    <div class="home-view">
      <!-- 侧边栏（全屏时隐藏） -->
      <aside v-show="!isFullscreen || !hasComic" class="sidebar">
        <div class="sidebar-header">
          <h1 class="app-title">📖 Comic Reader</h1>
          <div class="header-actions">
            <ThemeToggle />
            <button class="icon-btn" @click="showBookmarks = !showBookmarks" title="书签">
              📚
            </button>
            <button class="icon-btn" @click="showSettings = !showSettings" title="设置">
              ⚙️
            </button>
          </div>
        </div>

        <button class="select-folder-btn" @click="selectFolder">
          📁 选择文件夹
        </button>

        <div class="file-tree-container">
          <FileTree
            :trees="fileTrees"
            :current-comic-path="currentComic?.path"
            @select="handleNodeSelect"
            @expand="handleNodeExpand"
            @remove="handleRemoveTree"
          />
        </div>
      </aside>

      <!-- 主内容区 -->
      <main class="main-content">
        <!-- 有漫画时显示阅读器（全屏只改布局，不卸载组件） -->
        <div v-if="hasComic && currentComic" class="embedded-reader">
          <ComicViewer
            ref="viewerRef"
            :key="currentComic.path"
            :images="currentComic.images"
            :comic-path="currentComic.path"
            :comic-name="currentComic.name"
            :zoom-mode="settings.zoomMode"
            :custom-zoom="settings.customZoom"
            :preload-pages="settings.preloadPages"
            :aspect-ratio="settings.aspectRatio"
            :custom-aspect-width="settings.customAspectWidth"
            :custom-aspect-height="settings.customAspectHeight"
            :is-fullscreen="isFullscreen"
            :reading-mode="settings.readingMode"
            :page-turn-mode="settings.pageTurnMode"
            :images-per-page="settings.imagesPerPage"
            :grid-ratio="settings.gridRatio"
            @close="handleCloseReader"
            @zoom-in="handleZoomIn"
            @zoom-out="handleZoomOut"
            @toggle-fullscreen="toggleFullscreen"
            @image-change="applyPendingJump"
            @ready="handleViewerReady"
          />
        </div>

        <!-- 无漫画时显示提示 -->
        <div v-else-if="fileTrees.length === 0" class="empty-state">
          <div class="empty-icon">📚</div>
          <h2>欢迎使用 Comic Reader</h2>
          <p>点击左侧「选择文件夹」按钮开始浏览漫画</p>
          <p class="hint">支持 ZIP/CBZ 压缩包和图片文件夹</p>
        </div>
        <div v-else class="ready-state">
          <div class="ready-icon">👆</div>
          <h2>从左侧选择漫画开始阅读</h2>
          <p>📦 压缩包图标表示 ZIP 漫画</p>
          <p>📖 书本图标表示图片文件夹</p>
        </div>
      </main>

      <!-- 书签面板 -->
      <BookmarksPanel v-if="showBookmarks" :bookmarks="bookmarks" @close="showBookmarks = false"
        @select="handleBookmarkSelect" />

      <!-- 设置面板 -->
      <SettingsPanel v-if="showSettings" @close="showSettings = false" />
    </div>
  </div>
</template>

<style>
/* CSS 变量 - 浅色主题 */
:root {
  --bg-color: #ffffff;
  --text-color: #1a1a1a;
  --text-muted: #666666;
  --border-color: #e0e0e0;
  --hover-bg: rgba(0, 0, 0, 0.05);
  --primary-color: #3b82f6;
  --primary-bg: rgba(59, 130, 246, 0.1);
  --accent-color: #8b5cf6;
  --btn-bg: #f5f5f5;
  --btn-hover-bg: #ebebeb;
  --panel-bg: #ffffff;
  --sidebar-bg: #f8f9fa;
  --item-bg: #f5f5f5;
  --item-hover-bg: #ebebeb;
  --viewer-bg: #1a1a1a;
  --toolbar-bg: rgba(255, 255, 255, 0.95);
  --placeholder-bg: #f0f0f0;
  --progress-bg: rgba(0, 0, 0, 0.1);
  --slider-bg: #e0e0e0;
  --input-bg: #ffffff;
}

/* 深色主题 */
.dark {
  --bg-color: #1a1a1a;
  --text-color: #f0f0f0;
  --text-muted: #888888;
  --border-color: #333333;
  --hover-bg: rgba(255, 255, 255, 0.08);
  --primary-color: #60a5fa;
  --primary-bg: rgba(96, 165, 250, 0.15);
  --accent-color: #a78bfa;
  --btn-bg: #2a2a2a;
  --btn-hover-bg: #3a3a3a;
  --panel-bg: #242424;
  --sidebar-bg: #1e1e1e;
  --item-bg: #2a2a2a;
  --item-hover-bg: #3a3a3a;
  --viewer-bg: #0a0a0a;
  --toolbar-bg: rgba(40, 40, 40, 0.95);
  --placeholder-bg: #2a2a2a;
  --progress-bg: rgba(255, 255, 255, 0.1);
  --slider-bg: #444444;
  --input-bg: #2a2a2a;
}

* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html,
body,
#app {
  height: 100%;
  overflow: hidden;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
  background-color: var(--bg-color);
  color: var(--text-color);
  transition: background-color 0.3s, color 0.3s;
}

/*
 * 按钮默认不继承父级 color（UA 样式给的是 buttontext 黑色），
 * 深色主题下就成了深底黑字、几乎不可见。
 * 统一继承文字色，各组件再按需覆盖。
 */
button {
  font: inherit;
  color: inherit;
}

button:disabled {
  color: inherit;
}
</style>

<style scoped>
.app {
  height: 100%;
  display: flex;
  flex-direction: column;
}

/* ============ 错误提示面板 ============ */
/*
 * 错误面板固定在底部：顶部会遮挡侧栏的设置/书签按钮导致点不到，
 * 底部既不挡住主要交互区，也不影响阅读（工具栏在更下层）。
 */
.error-panel {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2000;
  max-height: 42vh;
  display: flex;
  flex-direction: column;
  background: #7f1d1d;
  color: #fee2e2;
  border-top: 2px solid #ef4444;
  box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.4);
  font-size: 13px;
}

.error-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: #991b1b;
  flex-shrink: 0;
}

.error-title {
  font-weight: 600;
}

.error-actions {
  display: flex;
  gap: 8px;
}

.error-btn {
  padding: 3px 10px;
  border: 1px solid #fca5a5;
  background: transparent;
  color: #fee2e2;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}

.error-btn:hover {
  background: rgba(255, 255, 255, 0.15);
}

.error-list {
  overflow-y: auto;
  padding: 6px 14px 10px;
}

.error-item {
  padding: 6px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.15);
}

.error-item:last-child {
  border-bottom: none;
}

.error-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.error-scope {
  font-weight: 600;
  color: #fecaca;
}

.error-time {
  opacity: 0.65;
  font-size: 11px;
}

.error-dismiss {
  margin-left: auto;
  background: transparent;
  border: none;
  color: #fecaca;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.7;
}

.error-dismiss:hover {
  opacity: 1;
}

.error-message {
  margin-top: 2px;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
}

.error-detail {
  margin-top: 2px;
  opacity: 0.75;
  font-size: 11px;
  word-break: break-all;
}

/* 主页视图 */
.home-view {
  display: flex;
  height: 100%;
  /* 面板以浮层形式叠加，需要定位上下文 */
  position: relative;
}

/* 侧边栏 */
.sidebar {
  width: 300px;
  min-width: 250px;
  max-width: 400px;
  background-color: var(--sidebar-bg);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  resize: horizontal;
  overflow: hidden;
}

.sidebar-header {
  padding: 16px;
  border-bottom: 1px solid var(--border-color);
}

.app-title {
  font-size: 18px;
  font-weight: 600;
  margin-bottom: 12px;
}

.header-actions {
  display: flex;
  gap: 8px;
}

.icon-btn {
  width: 40px;
  height: 40px;
  border: none;
  background-color: var(--btn-bg);
  border-radius: 8px;
  cursor: pointer;
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s;
}

.icon-btn:hover {
  background-color: var(--btn-hover-bg);
}

.select-folder-btn {
  margin: 16px;
  padding: 12px 16px;
  border: none;
  background-color: var(--primary-color);
  color: white;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity 0.15s;
}

.select-folder-btn:hover {
  opacity: 0.9;
}

/*
 * 深色主题的 --primary-color 是亮蓝 (#60a5fa)，白字压在上面
 * 对比度只有 2.54，改用深色文字。
 */
.dark .select-folder-btn {
  color: #0b1220;
}

.file-tree-container {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

/* 主内容区 */
.main-content {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

/* 嵌入式阅读器 */
.embedded-reader {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

/* 全屏阅读：同一组件仅切换布局，不卸载 */
.app.is-fullscreen .home-view {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background-color: var(--viewer-bg);
}

.app.is-fullscreen .main-content {
  width: 100%;
  height: 100%;
}

.empty-state,
.ready-state {
  text-align: center;
  max-width: 400px;
  padding: 40px;
}

.empty-icon,
.ready-icon {
  font-size: 64px;
  margin-bottom: 24px;
}

.empty-state h2,
.ready-state h2 {
  font-size: 24px;
  margin-bottom: 12px;
}

.empty-state p,
.ready-state p {
  color: var(--text-muted);
  margin-bottom: 8px;
}

.hint {
  font-size: 14px;
  opacity: 0.7;
}
</style>