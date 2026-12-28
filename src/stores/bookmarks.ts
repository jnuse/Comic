import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { invoke } from "@tauri-apps/api/core";
import type { Bookmark, ReadingProgress } from "../types";

export const useBookmarkStore = defineStore("bookmark", () => {
  // 状态
  const bookmarks = ref<Bookmark[]>([]);
  const isLoading = ref(false);

  /*
   * 书签索引：`comicPath:imageIndex` -> true
   * 原实现用 bookmarks.some() 逐个比对，1000 页漫画会退化成 O(页数 × 书签数)；
   * 改用 Set 后查询为 O(1)。
   */
  const bookmarkKeys = computed<Set<string>>(() => {
    const set = new Set<string>();
    for (const b of bookmarks.value) {
      set.add(`${b.comicPath}:${b.imageIndex}`);
    }
    return set;
  });

  function keyOf(comicPath: string, imageIndex: number) {
    return `${comicPath}:${imageIndex}`;
  }

  // 加载所有书签
  async function loadBookmarks() {
    isLoading.value = true;
    try {
      bookmarks.value = await invoke<Bookmark[]>("cmd_get_bookmarks");
    } catch (e) {
      console.error("加载书签失败:", e);
      bookmarks.value = [];
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * 清理孤儿数据：漫画文件/目录已不存在的进度与书签。
   * 数据随漫画的生命周期存在，启动时调用一次即可。
   */
  async function pruneOrphans() {
    try {
      const [removedProgress, removedBookmarks] = await invoke<[number, number]>(
        "cmd_prune_orphan_data",
      );
      if (removedProgress > 0 || removedBookmarks > 0) {
        console.info(
          `[清理] 移除失效进度 ${removedProgress} 条，失效书签 ${removedBookmarks} 条`,
        );
        // 同步内存中的书签列表
        await loadBookmarks();
      }
    } catch (e) {
      // 不上报日志则调用方无法感知失败，这里继续向上抛，由 App 统一呈现
      console.error("清理孤儿数据失败:", e);
      throw e;
    }
  }

  // 添加书签
  async function addBookmark(
    comicPath: string,
    comicName: string,
    imageIndex: number,
    note?: string,
  ) {
    const bookmark: Bookmark = {
      id: `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      comicPath,
      comicName,
      imageIndex,
      createdAt: Date.now(),
      note,
    };

    try {
      await invoke("cmd_add_bookmark", { bookmark });
      bookmarks.value.push(bookmark);
      return bookmark;
    } catch (e) {
      console.error("添加书签失败:", e);
      throw e;
    }
  }

  // 删除书签
  async function removeBookmark(bookmarkId: string) {
    try {
      await invoke("cmd_remove_bookmark", { bookmarkId });
      bookmarks.value = bookmarks.value.filter((b) => b.id !== bookmarkId);
    } catch (e) {
      console.error("删除书签失败:", e);
      throw e;
    }
  }

  // 获取漫画的书签
  function getComicBookmarks(comicPath: string): Bookmark[] {
    return bookmarks.value.filter((b) => b.comicPath === comicPath);
  }

  // 检查是否已收藏
  function isBookmarked(comicPath: string, imageIndex: number): boolean {
    return bookmarkKeys.value.has(keyOf(comicPath, imageIndex));
  }

  // 获取书签（如果存在）
  function getBookmark(
    comicPath: string,
    imageIndex: number,
  ): Bookmark | undefined {
    return bookmarks.value.find(
      (b) => b.comicPath === comicPath && b.imageIndex === imageIndex,
    );
  }

  // 切换书签状态
  async function toggleBookmark(
    comicPath: string,
    comicName: string,
    imageIndex: number,
  ) {
    const existing = getBookmark(comicPath, imageIndex);
    if (existing) {
      await removeBookmark(existing.id);
      return null;
    } else {
      return await addBookmark(comicPath, comicName, imageIndex);
    }
  }

  return {
    // 状态
    bookmarks,
    isLoading,
    // 方法
    loadBookmarks,
    pruneOrphans,
    addBookmark,
    removeBookmark,
    getComicBookmarks,
    isBookmarked,
    getBookmark,
    toggleBookmark,
  };
});

// 阅读进度 Store
export const useProgressStore = defineStore("progress", () => {
  // 状态
  const progressMap = ref<Record<string, ReadingProgress>>({});

  // 保存进度
  /**
   * 保存阅读进度。
   * 只记录"这本书看到哪"，不含缩放等阅读器设置
   * （缩放属于全局设置，换书不应改变）。
   */
  async function saveProgress(
    comicPath: string,
    imageIndex: number,
    scrollPosition: number,
    offsetRatio?: number,
  ) {
    const progress: ReadingProgress = {
      comicPath,
      lastImageIndex: imageIndex,
      scrollPosition,
      offsetRatio,
      lastReadTime: Date.now(),
    };

    try {
      await invoke("cmd_save_progress", { progress });
      progressMap.value[comicPath] = progress;
    } catch (e) {
      console.error("保存进度失败:", e);
    }
  }

  // 获取进度
  async function getProgress(
    comicPath: string,
  ): Promise<ReadingProgress | null> {
    // 先检查缓存
    if (progressMap.value[comicPath]) {
      return progressMap.value[comicPath];
    }

    try {
      const progress = await invoke<ReadingProgress | null>(
        "cmd_get_progress",
        {
          comicPath,
        },
      );
      if (progress) {
        progressMap.value[comicPath] = progress;
      }
      return progress;
    } catch (e) {
      console.error("获取进度失败:", e);
      return null;
    }
  }

  return {
    // 状态
    progressMap,
    // 方法
    saveProgress,
    getProgress,
  };
});
