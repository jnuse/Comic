// 文件节点
export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  isComic: boolean;
  isZip: boolean;
  imageCount: number;
  children?: FileNode[];
}

// 目录图片信息（打开漫画时一次性返回路径与尺寸）
export interface DirectoryImageInfo {
  path: string;
  width?: number | null;
  height?: number | null;
}

// ZIP 图片信息
export interface ZipImageInfo {
  index: number;
  name: string;
  path: string;
  size: number;
  width?: number | null;
  height?: number | null;
}

// 图片信息
export interface ImageInfo {
  index: number;
  name: string;
  path: string;
  width?: number;
  height?: number;
  data?: string;
}

// 漫画信息
export interface ComicInfo {
  path: string;
  name: string;
  isZip: boolean;
  imageCount: number;
  images: ImageInfo[];
}

// 阅读进度
export interface ReadingProgress {
  comicPath: string;
  lastImageIndex: number;
  scrollPosition: number;
  offsetRatio?: number; // 页内偏移比例（0-1），比像素更稳定
  lastReadTime: number;
}

// 书签
export interface Bookmark {
  id: string;
  comicPath: string;
  comicName: string;
  imageIndex: number;
  createdAt: number;
  note?: string;
}

// 主题类型
export type Theme = "light" | "dark" | "system";

/**
 * 界面风格（与明暗主题正交，可自由组合）。
 * quiet 安静工具 / paper 漫画纸感 / glass 玻璃拟态 / dense 密排效率
 */
export type UiStyle = "quiet" | "paper" | "glass" | "dense";

// 缩放模式
export type ZoomMode = "fit-width" | "fit-height" | "original" | "custom";

// 阅读器显示模式
export type ReaderMode = "embedded" | "fullscreen";

// 阅读模式（决定阅读方向与分栏）
// original: 原始模式（无方向偏好）
// manga:    日漫，从右到左、从上到下
// manhua:   国漫，从左到右、从上到下
export type ReadingMode = "original" | "manga" | "manhua";

// 翻页方式
// scroll: 瀑布流（连续纵向滚动）
// paged:  翻页（整页切换）
export type PageTurnMode = "scroll" | "paged";

// 网格单元格比例
// auto 为跟随图片自身尺寸，其余为固定比例
export type GridRatio =
  | "auto"
  | "3:4"
  | "9:16"
  | "1:1"
  | "4:3"
  | "16:9";

// 图片比例预设
export type AspectRatio =
  | "auto"
  | "3:4"
  | "9:16"
  | "1:1"
  | "4:3"
  | "16:9"
  | "custom";

// 设置
export interface Settings {
  theme: Theme;
  /** 界面风格 */
  uiStyle: UiStyle;
  zoomMode: ZoomMode;
  customZoom: number;
  /** 预加载页数：当前页前后各预加载多少「页」 */
  preloadPages: number;
  readerMode: ReaderMode;
  aspectRatio: AspectRatio;
  customAspectWidth: number;
  customAspectHeight: number;
  readingMode: ReadingMode;
  pageTurnMode: PageTurnMode;
  imagesPerPage: number;
  gridRatio: GridRatio;
}

// 打开的目录
export interface OpenedDirectory {
  path: string;
  openedAt: number;
}

// 应用数据
export interface AppData {
  settings: Settings;
  progress: Record<string, ReadingProgress>;
  bookmarks: Bookmark[];
  openedDirectories: OpenedDirectory[];
}

// 默认设置
export const defaultSettings: Settings = {
  theme: "system",
  uiStyle: "quiet",
  zoomMode: "fit-width",
  customZoom: 100,
  preloadPages: 3,
  readerMode: "embedded",
  aspectRatio: "auto",
  customAspectWidth: 3,
  customAspectHeight: 4,
  readingMode: "original",
  pageTurnMode: "scroll",
  imagesPerPage: 2,
  gridRatio: "auto",
};
