<script setup lang="ts">
import { ref, onMounted, computed, watchEffect } from 'vue';
import { open } from '@tauri-apps/plugin-dialog';
import FileTree from './components/FileTree.vue';
import ComicViewer from './components/ComicViewer.vue';
import ThemeToggle from './components/ThemeToggle.vue';
import BookmarksPanel from './components/BookmarksPanel.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import Icon from './components/Icon.vue';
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

/*
 * 界面风格写入 <html data-ui-style>：
 * 设计令牌按 [data-ui-style="..."] 定义在全局样式里，
 * 放在 html 上而非 .app 上，是为了让 panel、toolbar 等
 * 被 teleport 或 fixed 定位的元素也能继承到变量。
 */
watchEffect(() => {
  const style = settingsStore.settings.uiStyle ?? 'quiet';
  document.documentElement.dataset.uiStyle = style;
});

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
          <Icon :name="errorCollapsed ? 'chevron-right' : 'chevron-down'" :size="12" />
          <Icon name="alert-triangle" :size="13" />
          出现问题（{{ errorList.length }}）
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
            <button class="error-dismiss" @click="errorLog.dismiss(err.id)" title="忽略">
              <Icon name="x" :size="12" />
            </button>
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
          <h1 class="app-title"><Icon name="book" :size="17" /> Comic Reader</h1>
          <div class="header-actions">
            <ThemeToggle />
            <button class="icon-btn" @click="showBookmarks = !showBookmarks" title="书签">
              <Icon name="library-big" :size="17" />
            </button>
            <button class="icon-btn" @click="showSettings = !showSettings" title="设置">
              <Icon name="settings" :size="17" />
            </button>
          </div>
        </div>

        <button class="select-folder-btn" @click="selectFolder">
          <Icon name="folder-open" :size="16" />
          选择文件夹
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
          <div class="empty-icon"><Icon name="library-big" :size="52" :stroke-width="1.2" /></div>
          <h2>欢迎使用 Comic Reader</h2>
          <p>点击左侧「选择文件夹」按钮开始浏览漫画</p>
          <p class="hint">支持 ZIP/CBZ 压缩包和图片文件夹</p>
        </div>
        <div v-else class="ready-state">
          <div class="ready-icon"><Icon name="pointer" :size="46" :stroke-width="1.2" /></div>
          <h2>从左侧选择漫画开始阅读</h2>
          <p><Icon name="package" :size="14" /> 压缩包图标表示 ZIP 漫画</p>
          <p><Icon name="book" :size="14" /> 书本图标表示图片文件夹</p>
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
/* ============================================================
   设计令牌：风格（data-ui-style）× 明暗（.dark）两个正交维度
   风格通过 html[data-ui-style] 切换，明暗通过 .dark 类切换
   ============================================================ */

/* ---------- 风格 A：安静工具（默认） ---------- */
:root,
[data-ui-style="quiet"] {
  --bg-color: #ffffff;
  --text-color: #18181b;
  --text-muted: #71717a;
  --text-faint: #a1a1aa;
  --border-color: #e4e4e7;
  --border-soft: #f0f0f2;
  --hover-bg: rgba(0, 0, 0, 0.045);
  --primary-color: #3b82f6;
  --primary-bg: rgba(59, 130, 246, 0.10);
  --primary-fg: #ffffff;
  --accent-color: #8b5cf6;
  --btn-bg: #f4f4f5;
  --btn-hover-bg: #ebebed;
  --panel-bg: #ffffff;
  --sidebar-bg: #fafafa;
  --item-bg: #f4f4f5;
  --item-hover-bg: #ebebed;
  --viewer-bg: #0d0d0f;
  --toolbar-bg: rgba(250, 250, 250, 0.92);
  --placeholder-bg: #f4f4f5;
  --progress-bg: rgba(0, 0, 0, 0.10);
  --slider-bg: #e4e4e7;
  --input-bg: #ffffff;

  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 10px;
  --radius-full: 999px;

  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.05);
  --shadow-md: 0 4px 14px rgba(0, 0, 0, 0.10);
  --shadow-panel: -12px 0 40px rgba(0, 0, 0, 0.16);

  --title-weight: 650;
  --ui-gap: 12px;
  --icon-stroke: 1.75;
}

[data-ui-style="quiet"].dark,
html[data-ui-style="quiet"] .dark {
  --bg-color: #131316;
  --text-color: #ededf0;
  --text-muted: #8b8b94;
  --text-faint: #5f5f68;
  --border-color: #2b2b30;
  --border-soft: #222226;
  --hover-bg: rgba(255, 255, 255, 0.06);
  --primary-color: #6ea8fe;
  --primary-bg: rgba(110, 168, 254, 0.14);
  --primary-fg: #0b1220;
  --accent-color: #a78bfa;
  --btn-bg: #1f1f23;
  --btn-hover-bg: #2a2a30;
  --panel-bg: #17171a;
  --sidebar-bg: #141417;
  --item-bg: #1f1f23;
  --item-hover-bg: #2a2a30;
  --viewer-bg: #070708;
  --toolbar-bg: rgba(30, 30, 34, 0.94);
  --placeholder-bg: #1f1f23;
  --progress-bg: rgba(255, 255, 255, 0.10);
  --slider-bg: #3a3a40;
  --input-bg: #1f1f23;

  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.4);
  --shadow-md: 0 4px 14px rgba(0, 0, 0, 0.5);
  --shadow-panel: -12px 0 40px rgba(0, 0, 0, 0.55);
}

/* ---------- 风格 B：漫画纸感 ---------- */
[data-ui-style="paper"] {
  --bg-color: #faf7f2;
  --text-color: #1f1b16;
  --text-muted: #7a6f60;
  --text-faint: #a89c8a;
  --border-color: #d9cfbe;
  --border-soft: #e8dfd1;
  --hover-bg: rgba(120, 90, 50, 0.07);
  --primary-color: #d9482b;
  --primary-bg: rgba(217, 72, 43, 0.10);
  --primary-fg: #fff8f4;
  --accent-color: #b8860b;
  --btn-bg: #f0e9dd;
  --btn-hover-bg: #e8dfd1;
  --panel-bg: #faf7f2;
  --sidebar-bg: #f5f0e8;
  --item-bg: #f0e9dd;
  --item-hover-bg: #e8dfd1;
  --viewer-bg: #14110d;
  --toolbar-bg: rgba(250, 247, 242, 0.94);
  --placeholder-bg: #efe8dc;
  --progress-bg: rgba(31, 27, 22, 0.12);
  --slider-bg: #d9cfbe;
  --input-bg: #fffdfa;

  --radius-sm: 2px;
  --radius-md: 3px;
  --radius-lg: 4px;
  --radius-full: 6px;

  --shadow-sm: 1px 1px 0 rgba(31, 27, 22, 0.10);
  --shadow-md: 2px 2px 0 rgba(31, 27, 22, 0.12);
  --shadow-panel: -3px 0 0 rgba(31, 27, 22, 0.16);

  --title-weight: 800;
  --ui-gap: 12px;
  --icon-stroke: 2;
}

[data-ui-style="paper"].dark,
html[data-ui-style="paper"] .dark {
  --bg-color: #1a1713;
  --text-color: #f0e9dd;
  --text-muted: #a2937f;
  --text-faint: #6d6152;
  --border-color: #3a332a;
  --border-soft: #2c261f;
  --hover-bg: rgba(240, 226, 200, 0.07);
  --primary-color: #ef6a4a;
  --primary-bg: rgba(239, 106, 74, 0.14);
  --primary-fg: #1a1713;
  --accent-color: #d4a017;
  --btn-bg: #2a251e;
  --btn-hover-bg: #332d25;
  --panel-bg: #201c17;
  --sidebar-bg: #1d1a15;
  --item-bg: #2a251e;
  --item-hover-bg: #332d25;
  --viewer-bg: #0d0b09;
  --toolbar-bg: rgba(32, 28, 23, 0.95);
  --placeholder-bg: #2a251e;
  --progress-bg: rgba(240, 233, 221, 0.12);
  --slider-bg: #3a332a;
  --input-bg: #2a251e;

  --shadow-sm: 1px 1px 0 rgba(0, 0, 0, 0.35);
  --shadow-md: 2px 2px 0 rgba(0, 0, 0, 0.35);
  --shadow-panel: -3px 0 0 rgba(0, 0, 0, 0.4);
}

/* ---------- 风格 C：玻璃拟态 ---------- */
[data-ui-style="glass"] {
  --bg-color: #eef1f7;
  --text-color: #1b2233;
  --text-muted: #64708a;
  --text-faint: #98a2b8;
  --border-color: rgba(140, 158, 190, 0.28);
  --border-soft: rgba(140, 158, 190, 0.18);
  --hover-bg: rgba(255, 255, 255, 0.55);
  --primary-color: #635bff;
  --primary-bg: rgba(99, 91, 255, 0.14);
  --primary-fg: #ffffff;
  --accent-color: #06b6d4;
  --btn-bg: rgba(255, 255, 255, 0.55);
  --btn-hover-bg: rgba(255, 255, 255, 0.8);
  --panel-bg: rgba(255, 255, 255, 0.72);
  --sidebar-bg: rgba(255, 255, 255, 0.62);
  --item-bg: rgba(255, 255, 255, 0.5);
  --item-hover-bg: rgba(255, 255, 255, 0.75);
  --viewer-bg: #10131c;
  /* 工具栏浮在漫画之上，透明度不能太低，否则文字对比度不足 */
  --toolbar-bg: rgba(252, 253, 255, 0.90);
  --placeholder-bg: rgba(255, 255, 255, 0.4);
  --progress-bg: rgba(31, 45, 80, 0.12);
  --slider-bg: rgba(140, 158, 190, 0.35);
  --input-bg: rgba(255, 255, 255, 0.7);

  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 20px;
  --radius-full: 999px;

  --shadow-sm: 0 2px 8px rgba(31, 45, 80, 0.06);
  --shadow-md: 0 8px 28px rgba(31, 45, 80, 0.12);
  --shadow-panel: -12px 0 44px rgba(20, 30, 60, 0.22);

  --title-weight: 600;
  --ui-gap: 14px;
  --icon-stroke: 1.6;
}

[data-ui-style="glass"].dark,
html[data-ui-style="glass"] .dark {
  --bg-color: #0e1119;
  --text-color: #e8ecf6;
  --text-muted: #919bb2;
  --text-faint: #616b81;
  --border-color: rgba(255, 255, 255, 0.10);
  --border-soft: rgba(255, 255, 255, 0.06);
  --hover-bg: rgba(255, 255, 255, 0.09);
  --primary-color: #8b83ff;
  --primary-bg: rgba(139, 131, 255, 0.18);
  --primary-fg: #0e1119;
  --accent-color: #22d3ee;
  --btn-bg: rgba(40, 48, 68, 0.5);
  --btn-hover-bg: rgba(52, 62, 86, 0.7);
  /* 玻璃风格面板/侧栏需保证正文可读，不能过于透明 */
  --panel-bg: rgba(26, 32, 46, 0.90);
  --sidebar-bg: rgba(24, 29, 42, 0.88);
  --item-bg: rgba(40, 48, 68, 0.5);
  --item-hover-bg: rgba(52, 62, 86, 0.7);
  --viewer-bg: #06080d;
  --toolbar-bg: rgba(34, 41, 58, 0.94);
  --placeholder-bg: rgba(40, 48, 68, 0.5);
  --progress-bg: rgba(255, 255, 255, 0.12);
  --slider-bg: rgba(255, 255, 255, 0.16);
  --input-bg: rgba(40, 48, 68, 0.6);

  --shadow-sm: 0 2px 8px rgba(0, 0, 0, 0.3);
  --shadow-md: 0 8px 28px rgba(0, 0, 0, 0.5);
  --shadow-panel: -12px 0 44px rgba(0, 0, 0, 0.55);
}

[data-ui-style="glass"] {
  /* 玻璃风格需要背景渐变才看得出层次 */
  background: linear-gradient(150deg, #eef1f7 0%, #e4ebf7 45%, #eaedf8 100%);
}

[data-ui-style="glass"].dark,
html[data-ui-style="glass"] .dark {
  background: linear-gradient(150deg, #0e1119 0%, #131828 45%, #0f131d 100%);
}

/* ---------- 风格 D：密排效率 ---------- */
[data-ui-style="dense"] {
  --bg-color: #ffffff;
  --text-color: #101014;
  --text-muted: #5c5c66;
  --text-faint: #8e8e99;
  --border-color: #d8d8de;
  --border-soft: #e8e8ec;
  --hover-bg: rgba(0, 0, 0, 0.055);
  --primary-color: #2563eb;
  --primary-bg: rgba(37, 99, 235, 0.10);
  --primary-fg: #ffffff;
  --accent-color: #7c3aed;
  --btn-bg: #f2f2f5;
  --btn-hover-bg: #e8e8ec;
  --panel-bg: #ffffff;
  --sidebar-bg: #f6f6f8;
  --item-bg: #f2f2f5;
  --item-hover-bg: #e8e8ec;
  --viewer-bg: #0a0a0b;
  --toolbar-bg: rgba(246, 246, 248, 0.96);
  --placeholder-bg: #f2f2f5;
  --progress-bg: rgba(0, 0, 0, 0.12);
  --slider-bg: #d8d8de;
  --input-bg: #ffffff;

  --radius-sm: 0px;
  --radius-md: 2px;
  --radius-lg: 3px;
  --radius-full: 4px;

  --shadow-sm: none;
  --shadow-md: 0 2px 8px rgba(0, 0, 0, 0.12);
  --shadow-panel: -1px 0 0 rgba(0, 0, 0, 0.12);

  --title-weight: 600;
  --ui-gap: 6px;
  --icon-stroke: 1.9;
}

[data-ui-style="dense"].dark,
html[data-ui-style="dense"] .dark {
  --bg-color: #0d0d0f;
  --text-color: #f0f0f2;
  --text-muted: #85858f;
  --text-faint: #5a5a63;
  --border-color: #26262b;
  --border-soft: #1e1e22;
  --hover-bg: rgba(255, 255, 255, 0.07);
  --primary-color: #7aa2ff;
  --primary-bg: rgba(122, 162, 255, 0.14);
  --primary-fg: #0b1220;
  --accent-color: #a78bfa;
  --btn-bg: #1c1c20;
  --btn-hover-bg: #26262c;
  --panel-bg: #141417;
  --sidebar-bg: #111114;
  --item-bg: #1c1c20;
  --item-hover-bg: #26262c;
  --viewer-bg: #050506;
  --toolbar-bg: rgba(20, 20, 23, 0.96);
  --placeholder-bg: #1c1c20;
  --progress-bg: rgba(255, 255, 255, 0.12);
  --slider-bg: #26262b;
  --input-bg: #1c1c20;

  --shadow-sm: none;
  --shadow-md: 0 2px 8px rgba(0, 0, 0, 0.5);
  --shadow-panel: -1px 0 0 rgba(255, 255, 255, 0.08);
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

/* 纸感风格：极淡网点纹理，模拟印刷纸张 */
[data-ui-style="paper"] .main-content::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: radial-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px);
  background-size: 4px 4px;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
  background: var(--bg-color);
  color: var(--text-color);
  transition: background 0.3s, color 0.3s;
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
  /*
   * 必须显式设置前景/背景色：
   * 文字颜色原本从 body 继承，而 body 在 html 上，拿到的永远是浅色变量；
   * .app.dark 重定义的变量只对其子孙生效，
   * 不在这里落一次，深色主题下就会深底深字、对比度接近 1。
   */
  color: var(--text-color);
  background: var(--bg-color);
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
  border-radius: var(--radius-sm);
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.app-title {
  font-size: 16px;
  font-weight: var(--title-weight);
  margin: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}

/* 标题里的书本图标用主色，作为品牌点缀 */
.app-title :deep(.icon) {
  color: var(--primary-color);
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
  border-radius: var(--radius-md);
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
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  background-color: var(--primary-color);
  color: var(--primary-fg);
  border-radius: var(--radius-md);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity 0.15s;
}

.select-folder-btn:hover {
  opacity: 0.9;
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
  /* 纸感风格的网点纹理以它为定位基准 */
  position: relative;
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