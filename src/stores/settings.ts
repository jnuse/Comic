import { defineStore } from "pinia";
import { ref, watch, computed } from "vue";
import { invoke } from "@tauri-apps/api/core";
import type {
  Settings,
  Theme,
  UiStyle,
  ZoomMode,
  ReaderMode,
  AspectRatio,
  ReadingMode,
  PageTurnMode,
  GridRatio,
} from "../types";
import { defaultSettings } from "../types";
import { usePreferredDark, useDebounceFn } from "@vueuse/core";

export const useSettingsStore = defineStore("settings", () => {
  // 状态
  const settings = ref<Settings>({ ...defaultSettings });
  const isLoading = ref(false);

  // 系统暗色模式
  const prefersDark = usePreferredDark();

  // 计算实际主题
  const actualTheme = computed<"light" | "dark">(() => {
    if (settings.value.theme === "system") {
      return prefersDark.value ? "dark" : "light";
    }
    return settings.value.theme;
  });

  // 是否为暗色模式
  const isDark = computed(() => actualTheme.value === "dark");

  /** 校验界面风格合法性，未知值回落到 quiet */
  function normalizeUiStyle(value: unknown): UiStyle {
    return value === "paper" || value === "glass" || value === "dense"
      ? value
      : "quiet";
  }

  // 加载设置
  // 校验阅读模式合法性（兼容旧数据中已废弃的取值，如 "webtoon"）
  function normalizeReadingMode(value: unknown): ReadingMode {
    return value === "manga" || value === "manhua" || value === "original"
      ? value
      : defaultSettings.readingMode;
  }

  async function loadSettings() {
    isLoading.value = true;
    try {
      const data = await invoke<Settings>("cmd_get_settings");
      settings.value = { ...defaultSettings, ...data };
      // 兜底：旧版本可能存了已移除的模式
      settings.value.readingMode = normalizeReadingMode(settings.value.readingMode);
      settings.value.uiStyle = normalizeUiStyle(settings.value.uiStyle);
    } catch (e) {
      console.error("加载设置失败:", e);
      // 使用默认设置
      settings.value = { ...defaultSettings };
    } finally {
      isLoading.value = false;
    }
  }

  // 保存设置（防抖：避免拖动滑块时频繁写盘）
  const debouncedSave = useDebounceFn(async () => {
    try {
      await invoke("cmd_save_settings", { settings: settings.value });
    } catch (e) {
      console.error("保存设置失败:", e);
    }
  }, 300);

  // 保存设置（立即写入，用于切换类操作）
  async function saveSettings() {
    await debouncedSave();
  }

  // 立即保存（应用退出/切换设置时可选调用）
  async function saveSettingsNow() {
    try {
      await invoke("cmd_save_settings", { settings: settings.value });
    } catch (e) {
      console.error("保存设置失败:", e);
    }
  }

  // 设置主题
  function setTheme(theme: Theme) {
    settings.value.theme = theme;
    saveSettings();
  }

  // 设置界面风格
  function setUiStyle(style: UiStyle) {
    settings.value.uiStyle = style;
    saveSettings();
  }

  // 设置缩放模式
  function setZoomMode(mode: ZoomMode) {
    settings.value.zoomMode = mode;
    saveSettings();
  }

  // 设置自定义缩放
  function setCustomZoom(zoom: number) {
    settings.value.customZoom = Math.max(10, Math.min(500, zoom));
    saveSettings();
  }

  // 设置预加载数量
  // 设置预加载页数（0~10 页，按页计算，而非图片张数）
  function setPreloadPages(pages: number) {
    settings.value.preloadPages = Math.max(0, Math.min(10, Math.round(pages)));
    saveSettings();
  }

  // 设置阅读器模式
  function setReaderMode(mode: ReaderMode) {
    settings.value.readerMode = mode;
    saveSettings();
  }

  // 设置图片比例
  function setAspectRatio(ratio: AspectRatio) {
    settings.value.aspectRatio = ratio;
    saveSettings();
  }

  // 设置阅读模式（原始/日漫/国漫）
  function setReadingMode(mode: ReadingMode) {
    settings.value.readingMode = mode;
    // 每页张数需为偶数且至少 2
    if (settings.value.imagesPerPage < 2) {
      settings.value.imagesPerPage = 2;
    }
    saveSettings();
  }

  // 设置翻页方式（瀑布流/翻页）
  function setPageTurnMode(mode: PageTurnMode) {
    settings.value.pageTurnMode = mode;
    saveSettings();
  }

  // 设置每页图片张数（强制为偶数，且至少 2）
  function setImagesPerPage(count: number) {
    const even = Math.max(2, Math.round(count / 2) * 2);
    settings.value.imagesPerPage = Math.min(16, even);
    saveSettings();
  }

  // 设置网格单元格比例
  function setGridRatio(ratio: GridRatio) {
    settings.value.gridRatio = ratio;
    saveSettings();
  }

  // 设置自定义比例
  function setCustomAspectRatio(width: number, height: number) {
    settings.value.customAspectWidth = Math.max(1, Math.min(100, width));
    settings.value.customAspectHeight = Math.max(1, Math.min(100, height));
    saveSettings();
  }

  // 监听主题变化，应用到 HTML
  watch(
    actualTheme,
    (theme) => {
      if (theme === "dark") {
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }
    },
    { immediate: true },
  );

  return {
    // 状态
    settings,
    isLoading,
    // 计算属性
    actualTheme,
    isDark,
    // 方法
    loadSettings,
    saveSettings,
    saveSettingsNow,
    setTheme,
    setUiStyle,
    setZoomMode,
    setCustomZoom,
    setPreloadPages,
    setReaderMode,
    setAspectRatio,
    setCustomAspectRatio,
    setReadingMode,
    setPageTurnMode,
    setImagesPerPage,
    setGridRatio,
  };
});
