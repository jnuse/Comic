<template>
  <SidePanel title="设置" root-class="settings-panel" @close="$emit('close')">
    <template #title-icon><Icon name="settings" :size="15" /></template>
    <!-- 主题设置 -->
    <div class="setting-group">
      <label class="setting-label">主题</label>
      <div class="setting-options">
        <button
          v-for="option in themeOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.theme === option.value }"
          @click="settingsStore.setTheme(option.value)"
        >
          <Icon :name="option.icon" :size="15" />
          {{ option.label }}
        </button>
      </div>
    </div>

    <!-- 界面风格 -->
    <div class="setting-group">
      <label class="setting-label">界面风格</label>
      <div class="setting-options">
        <button
          v-for="option in uiStyleOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.uiStyle === option.value }"
          :title="option.hint"
          @click="settingsStore.setUiStyle(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
      <p class="setting-hint">{{ uiStyleHint }}</p>
    </div>

    <!-- 阅读模式 -->
    <div class="setting-group">
      <label class="setting-label">阅读模式</label>
      <div class="setting-options">
        <button
          v-for="option in readerModeOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.readerMode === option.value }"
          @click="settingsStore.setReaderMode(option.value)"
        >
          <Icon :name="option.icon" :size="15" />
          {{ option.label }}
        </button>
      </div>
      <p class="setting-hint">嵌入模式：保留文件树以便快速切换漫画</p>
    </div>

    <!-- 漫画类型 / 阅读方向 -->
    <div class="setting-group">
      <label class="setting-label">漫画类型</label>
      <div class="setting-options">
        <button
          v-for="option in comicTypeOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.readingMode === option.value }"
          @click="settingsStore.setReadingMode(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
      <p class="setting-hint">{{ comicTypeHint }}</p>
    </div>

    <!-- 翻页方式 -->
    <div class="setting-group">
      <label class="setting-label">翻页方式</label>
      <div class="setting-options">
        <button
          v-for="option in pageTurnOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.pageTurnMode === option.value }"
          @click="settingsStore.setPageTurnMode(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
      <p class="setting-hint">{{ pageTurnHint }}</p>
    </div>

    <!-- 每页张数（日漫/国漫，瀑布流与翻页都生效） -->
    <div class="setting-group" v-if="showImagesPerPage">
      <label class="setting-label">每页图片张数</label>
      <div class="slider-group">
        <input
          type="range"
          min="2"
          max="16"
          step="2"
          :value="settings.imagesPerPage"
          @input="handleImagesPerPageChange"
          class="preload-slider"
        />
        <span class="preload-value">{{ settings.imagesPerPage }} 张</span>
      </div>
      <p class="setting-hint">必须为偶数，每行固定 2 张</p>

      <label class="setting-label" style="margin-top: 16px">网格格子比例</label>
      <div class="setting-options">
        <button
          v-for="option in gridRatioOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.gridRatio === option.value }"
          @click="settingsStore.setGridRatio(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <!-- 图片宽高比 -->
    <div class="setting-group">
      <label class="setting-label">图片显示比例</label>
      <div class="setting-options">
        <button
          v-for="option in aspectRatioOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.aspectRatio === option.value }"
          @click="settingsStore.setAspectRatio(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <!-- 自定义宽高比 -->
    <div class="setting-group" v-if="settings.aspectRatio === 'custom'">
      <label class="setting-label">自定义比例</label>
      <div class="custom-aspect-group">
        <input
          type="number"
          min="1"
          max="100"
          :value="settings.customAspectWidth"
          @input="handleCustomAspectWidthChange"
          class="aspect-input"
          placeholder="宽"
        />
        <span class="aspect-separator">:</span>
        <input
          type="number"
          min="1"
          max="100"
          :value="settings.customAspectHeight"
          @input="handleCustomAspectHeightChange"
          class="aspect-input"
          placeholder="高"
        />
      </div>
    </div>

    <!-- 缩放模式 -->
    <div class="setting-group">
      <label class="setting-label">缩放模式</label>
      <div class="setting-options">
        <button
          v-for="option in zoomOptions"
          :key="option.value"
          class="option-btn"
          :class="{ active: settings.zoomMode === option.value }"
          @click="settingsStore.setZoomMode(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <!-- 自定义缩放 -->
    <div class="setting-group" v-if="settings.zoomMode === 'custom'">
      <label class="setting-label">缩放比例</label>
      <div class="slider-group">
        <input
          type="range"
          min="10"
          max="500"
          :value="settings.customZoom"
          @input="handleZoomChange"
          class="zoom-slider"
        />
        <span class="zoom-value">{{ Math.round(settings.customZoom) }}%</span>
      </div>
    </div>

    <!-- 预加载页数 -->
    <div class="setting-group">
      <label class="setting-label">预加载页数</label>
      <div class="slider-group">
        <input
          type="range"
          min="0"
          max="10"
          step="1"
          :value="settings.preloadPages"
          @input="handlePreloadChange"
          class="preload-slider"
        />
        <span class="preload-value">{{ settings.preloadPages }} 页</span>
      </div>
      <p class="setting-hint">{{ preloadHint }}</p>
    </div>
  </SidePanel>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useSettingsStore } from "../stores";
import type {
  Theme,
  UiStyle,
  ZoomMode,
  ReaderMode,
  AspectRatio,
  ReadingMode,
  PageTurnMode,
  GridRatio,
} from "../types";
import SidePanel from "./SidePanel.vue";
import Icon from "./Icon.vue";
import type { IconName } from "./icons";

defineEmits<{
  (e: "close"): void;
}>();

const settingsStore = useSettingsStore();
const settings = computed(() => settingsStore.settings);

const uiStyleOptions: { value: UiStyle; label: string; hint: string }[] = [
  { value: "quiet", label: "安静工具", hint: "灰阶为主，强调色只标当前状态" },
  { value: "paper", label: "漫画纸感", hint: "暖白纸张、墨色描边、橙红点缀" },
  { value: "glass", label: "玻璃拟态", hint: "半透明模糊、大圆角、冷调渐变" },
  { value: "dense", label: "密排效率", hint: "高信息密度、紧行距、直角" },
];

const uiStyleHint = computed(() => {
  const found = uiStyleOptions.find((o) => o.value === settings.value.uiStyle);
  return found?.hint ?? "";
});

const themeOptions: { value: Theme; label: string; icon: IconName }[] = [
  { value: "light", label: "浅色", icon: "sun" },
  { value: "dark", label: "深色", icon: "moon" },
  { value: "system", label: "系统", icon: "monitor" },
];

const comicTypeOptions: { value: ReadingMode; label: string }[] = [
  { value: "original", label: "原始" },
  { value: "manga", label: "日漫" },
  { value: "manhua", label: "国漫" },
];

const gridRatioOptions: { value: GridRatio; label: string }[] = [
  { value: "auto", label: "跟随图片" },
  { value: "3:4", label: "3:4" },
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
  { value: "4:3", label: "4:3" },
  { value: "16:9", label: "16:9" },
];

const pageTurnOptions: { value: PageTurnMode; label: string }[] = [
  { value: "scroll", label: "瀑布流" },
  { value: "paged", label: "翻页" },
];

const comicTypeHint = computed(() => {
  switch (settings.value.readingMode) {
    case "manga":
      return "日漫：从右到左、从上到下";
    case "manhua":
      return "国漫：从左到右、从上到下";
    default:
      return "原始模式：不做方向与分页处理";
  }
});

// 预加载提示：按页计算，并给出当前模式下的实际图片张数
const preloadHint = computed(() => {
  const pages = settings.value.preloadPages;
  if (pages === 0) return "不预加载，翻页时按需加载";

  const supportsGrid =
    settings.value.readingMode === "manga" || settings.value.readingMode === "manhua";
  const perPage = supportsGrid ? settings.value.imagesPerPage : 1;
  const images = (pages * 2 + 1) * perPage;

  const unit = perPage > 1 ? `最多 ${images} 张图片（每页 ${perPage} 张）` : `共 ${images} 张图片`;
  return `当前页前后各预加载 ${pages} 页，${unit}`;
});

const pageTurnHint = computed(() =>
  settings.value.pageTurnMode === "paged" ? "整页切换，可用方向键翻页" : "连续纵向滚动",
);

// 日漫/国漫在瀑布流与翻页下都可设置每页张数
const showImagesPerPage = computed(
  () => settings.value.readingMode === "manga" || settings.value.readingMode === "manhua",
);

function handleImagesPerPageChange(event: Event) {
  const target = event.target as HTMLInputElement;
  settingsStore.setImagesPerPage(Number(target.value));
}

const readerModeOptions: { value: ReaderMode; label: string; icon: IconName }[] = [
  { value: "embedded", label: "嵌入", icon: "panel-left" },
  { value: "fullscreen", label: "全屏", icon: "maximize" },
];

const aspectRatioOptions: { value: AspectRatio; label: string }[] = [
  { value: "auto", label: "自动" },
  { value: "3:4", label: "3:4" },
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
  { value: "4:3", label: "4:3" },
  { value: "16:9", label: "16:9" },
  { value: "custom", label: "自定义" },
];

const zoomOptions: { value: ZoomMode; label: string }[] = [
  { value: "fit-width", label: "适应宽度" },
  { value: "fit-height", label: "适应高度" },
  { value: "original", label: "原始尺寸" },
  { value: "custom", label: "自定义" },
];

function handleZoomChange(event: Event) {
  const target = event.target as HTMLInputElement;
  settingsStore.setCustomZoom(Number(target.value));
}

function handlePreloadChange(event: Event) {
  const target = event.target as HTMLInputElement;
  settingsStore.setPreloadPages(Number(target.value));
}

function handleCustomAspectWidthChange(event: Event) {
  const target = event.target as HTMLInputElement;
  const width = Number(target.value) || 3;
  settingsStore.setCustomAspectRatio(width, settings.value.customAspectHeight);
}

function handleCustomAspectHeightChange(event: Event) {
  const target = event.target as HTMLInputElement;
  const height = Number(target.value) || 4;
  settingsStore.setCustomAspectRatio(settings.value.customAspectWidth, height);
}
</script>

<style scoped>
.setting-group {
  margin-bottom: 24px;
}

.setting-label {
  display: block;
  font-weight: 500;
  margin-bottom: 12px;
  color: var(--text-color);
}

.setting-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.option-btn {
  padding: 8px 16px;
  border: 1px solid var(--border-color);
  background-color: var(--btn-bg);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 14px;
  transition: all 0.15s;
}

.option-btn:hover {
  background-color: var(--btn-hover-bg);
}

.option-btn.active {
  background-color: var(--primary-color);
  color: var(--primary-fg);
  border-color: var(--primary-color);
}


.slider-group {
  display: flex;
  align-items: center;
  gap: 12px;
}

.zoom-slider,
.preload-slider {
  flex: 1;
  height: 4px;
  appearance: none;
  background-color: var(--slider-bg);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.zoom-slider::-webkit-slider-thumb,
.preload-slider::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  background-color: var(--primary-color);
  border-radius: 50%;
  cursor: pointer;
}

.zoom-value,
.preload-value {
  min-width: 50px;
  text-align: right;
  font-weight: 500;
}

.setting-hint {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 8px;
  margin-bottom: 0;
}

.custom-aspect-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.aspect-input {
  width: 60px;
  padding: 8px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background-color: var(--input-bg);
  color: var(--text-color);
  font-size: 14px;
  text-align: center;
}

.aspect-input:focus {
  outline: none;
  border-color: var(--primary-color);
}

.aspect-separator {
  font-weight: bold;
  font-size: 16px;
}
</style>
