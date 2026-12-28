import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { invoke } from "@tauri-apps/api/core";
import type { FileNode, ComicInfo, ImageInfo, ZipImageInfo, DirectoryImageInfo, OpenedDirectory } from "../types";

const isDev = import.meta.env.DEV;

export const useComicStore = defineStore("comic", () => {
  // 状态
  const fileTrees = ref<FileNode[]>([]);  // 改为数组，支持多个根节点
  const currentComic = ref<ComicInfo | null>(null);
  const isLoading = ref(false);
  const loadingProgress = ref(0);
  const error = ref<string | null>(null);
  // 已加载图片的 URL（响应式，供 UI 读取）。唯一所有权：Blob URL 只由本 store 创建与释放
  const loadedImages = ref<Record<number, string>>({});
  // 正在加载中的请求（去重，避免同一 index 重复建立 IPC）
  const imageLoadPromises = new Map<number, Promise<string>>();
  // 每个索引的请求序号：evict 时递增，使进行中的旧任务失效。
  // 注意：不能用“已淘汰集合”，否则一旦淘汰过，该索引将永远无法再加载。
  const requestTokens = new Map<number, number>();

  function bumpToken(index: number): number {
    const next = (requestTokens.get(index) ?? 0) + 1;
    requestTokens.set(index, next);
    return next;
  }

  // 计算属性
  const hasComic = computed(() => currentComic.value !== null);
  const imageCount = computed(() => currentComic.value?.imageCount ?? 0);

  // 扫描目录（降低默认深度以优化性能）
  async function scanDirectory(path: string, maxDepth: number = 5, persist: boolean = true) {
    isLoading.value = true;
    error.value = null;

    try {
      const tree = await invoke<FileNode>("cmd_scan_directory", {
        path,
        maxDepth,
      });
      
      // 检查是否已存在相同路径的树
      const existingIndex = fileTrees.value.findIndex(t => t.path === tree.path);
      if (existingIndex >= 0) {
        // 替换已存在的树
        fileTrees.value[existingIndex] = tree;
      } else {
        // 添加新树
        fileTrees.value.push(tree);
      }
      
      // 仅保存到持久化存储（opt-out 用于启动恢复时不刷新 openedAt）
      if (persist) {
        await saveOpenedDirectory(path);
      }
      
      return tree;
    } catch (e) {
      error.value = String(e);
      throw e;
    } finally {
      isLoading.value = false;
    }
  }

  // 按需扫描子目录（展开时调用），就地替换对应节点的 children
  async function loadChildren(node: FileNode, maxDepth: number = 1) {
    if (!node.isDirectory) return;
    // 已有子节点则不重复扫描
    if (node.children && node.children.length > 0) return;

    try {
      const subtree = await invoke<FileNode>("cmd_scan_directory", {
        path: node.path,
        maxDepth,
      });
      node.children = subtree.children ?? [];
    } catch (e) {
      console.error(`扫描子目录失败: ${node.path}`, e);
      node.children = [];
    }
  }

  // 移除文件树
  async function removeFileTree(path: string) {
    const index = fileTrees.value.findIndex(t => t.path === path);
    if (index >= 0) {
      fileTrees.value.splice(index, 1);
    }
    
    // 从持久化存储中移除
    await removeOpenedDirectory(path);
  }

  // 保存打开的目录
  async function saveOpenedDirectory(path: string) {
    try {
      await invoke("cmd_save_opened_directory", { path });
    } catch (e) {
      console.error("保存目录失败:", e);
    }
  }

  // 移除打开的目录
  async function removeOpenedDirectory(path: string) {
    try {
      await invoke("cmd_remove_opened_directory", { path });
    } catch (e) {
      console.error("移除目录失败:", e);
    }
  }

  // 加载已保存的目录
  async function loadSavedDirectories() {
    try {
      const directories = await invoke<OpenedDirectory[]>("cmd_get_opened_directories");
      
      // 按打开时间倒序加载
      const failures: string[] = [];
      for (const dir of directories) {
        try {
          // 启动恢复时只扫一层，子目录在展开时按需加载
          await scanDirectory(dir.path, 1, false);
        } catch (e) {
          console.error(`加载目录 ${dir.path} 失败:`, e);
          failures.push(`${dir.path}: ${String(e)}`);
          // 如果加载失败，从持久化存储中移除
          await removeOpenedDirectory(dir.path);
        }
      }
      if (failures.length > 0) {
        // 汇总抛出，交由调用方上报到界面（便于无开发者工具时定位）
        throw new Error(`部分目录加载失败：${failures.join(' | ')}`);
      }
    } catch (e) {
      console.error("加载已保存的目录失败:", e);
      throw e;
    }
  }

  // 打开漫画（文件夹）
  async function openComicFromFolder(path: string, name: string) {
    isLoading.value = true;
    loadingProgress.value = 0;
    error.value = null;

    try {
      const infos = await invoke<DirectoryImageInfo[]>("cmd_get_directory_images_with_dimensions", {
        path,
      });

      const images: ImageInfo[] = infos.map((info, index) => ({
        index,
        name:
          info.path.split("/").pop() ||
          info.path.split("\\").pop() ||
          `image_${index}`,
        path: info.path,
        width: info.width ?? 800,
        height: info.height ?? 1200,
      }));

      // 覆盖前释放旧漫画的 Blob URL，避免泄漏
      releaseCurrentComic();

      currentComic.value = {
        path,
        name,
        isZip: false,
        imageCount: images.length,
        images,
      };

      return currentComic.value;
    } catch (e) {
      error.value = String(e);
      throw e;
    } finally {
      isLoading.value = false;
    }
  }

  // 打开漫画（ZIP）
  async function openComicFromZip(path: string, name: string) {
    isLoading.value = true;
    loadingProgress.value = 0;
    error.value = null;

    try {
      const zipImages = await invoke<ZipImageInfo[]>("cmd_get_zip_images", {
        path,
      });

      const images: ImageInfo[] = zipImages.map((img, index) => ({
        index,
        name: img.name,
        path: img.path,
        width: img.width ?? 800,
        height: img.height ?? 1200,
      }));

      // 覆盖前释放旧漫画的 Blob URL，避免泄漏
      releaseCurrentComic();

      currentComic.value = {
        path,
        name,
        isZip: true,
        imageCount: images.length,
        images,
      };

      return currentComic.value;
    } catch (e) {
      error.value = String(e);
      throw e;
    } finally {
      isLoading.value = false;
    }
  }

  // 打开漫画（自动判断类型）
  async function openComic(path: string, name: string, isZip: boolean) {
    if (isZip) {
      return openComicFromZip(path, name);
    } else {
      return openComicFromFolder(path, name);
    }
  }

  // 加载图片（使用 Blob URL 优化内存）
  // 唯一所有权：Blob URL 只在本 store 创建、缓存与释放
  async function loadImage(index: number): Promise<string> {
    const startTime = isDev ? performance.now() : 0;
    if (isDev) console.log(`[性能-Store] 开始加载图片 ${index}`);

    if (!currentComic.value) {
      throw new Error("没有打开的漫画");
    }

    const image = currentComic.value.images[index];
    if (!image) {
      throw new Error(`图片索引越界: ${index}`);
    }

    // 已经加载过
    if (loadedImages.value[index]) {
      if (isDev) console.log(`[性能-Store] 图片 ${index} 已缓存，直接返回`);
      return loadedImages.value[index];
    }

    // 正在加载中：复用同一个 promise，避免重复 IPC
    const pending = imageLoadPromises.get(index);
    if (pending) {
      if (isDev) console.log(`[性能-Store] 图片 ${index} 正在加载中，复用 Promise`);
      return pending;
    }

    const token = bumpToken(index);

    const task = (async (): Promise<string> => {
      try {
        let bytes: number[];
        if (currentComic.value?.isZip) {
          bytes = await invoke<number[]>("cmd_read_zip_image_bytes", {
            zipPath: currentComic.value.path,
            imagePath: image.path,
          });
        } else {
          bytes = await invoke<number[]>("cmd_read_image_bytes", {
            path: image.path,
          });
        }

        const blob = new Blob([new Uint8Array(bytes)], { type: getMimeType(image.path) });
        const blobUrl = URL.createObjectURL(blob);

        // 加载期间漫画被切换，或该索引被新的请求/淘汰取代：丢弃结果，避免泄漏 URL
        if (currentComic.value?.images[index] !== image || requestTokens.get(index) !== token) {
          URL.revokeObjectURL(blobUrl);
          throw new Error(`图片 ${index} 加载已取消`);
        }

        image.data = blobUrl; // 保留 ImageInfo.data 兼容旧代码
        loadedImages.value[index] = blobUrl;

        if (isDev) {
          const totalTime = performance.now() - startTime;
          console.log(`[性能-Store] 图片 ${index} 总耗时: ${totalTime.toFixed(2)}ms`);
        }
        return blobUrl;
      } catch (e) {
        throw new Error(`加载图片失败: ${e}`);
      } finally {
        imageLoadPromises.delete(index);
      }
    })();

    imageLoadPromises.set(index, task);
    return task;
  }

  // 获取 MIME 类型
  function getMimeType(path: string): string {
    const ext = path.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg';
      case 'png':
        return 'image/png';
      case 'gif':
        return 'image/gif';
      case 'webp':
        return 'image/webp';
      case 'bmp':
        return 'image/bmp';
      case 'tiff':
      case 'tif':
        return 'image/tiff';
      default:
        return 'image/jpeg';
    }
  }

  // 预加载图片
  async function preloadImages(startIndex: number, count: number) {
    if (!currentComic.value) return;

    const tasks: Promise<void>[] = [];

    for (
      let i = startIndex;
      i < startIndex + count && i < currentComic.value.imageCount;
      i++
    ) {
      if (!loadedImages.value[i]) {
        tasks.push(
          loadImage(i)
            .then(() => {})
            .catch(() => {
              // 静默处理预加载错误
            }),
        );
      }
    }

    await Promise.all(tasks);
  }

  // 释放指定图片的缓存数据（包括释放 Blob URL）
  function evictImage(index: number) {
    // 递增该索引的请求序号，使进行中的旧任务失效（但后续重新加载不受影响）
    bumpToken(index);

    const url = loadedImages.value[index];
    if (url) {
      if (url.startsWith("blob:")) {
        URL.revokeObjectURL(url);
      }
      delete loadedImages.value[index];
      if (currentComic.value?.images[index]) {
        currentComic.value.images[index].data = undefined;
      }
    }
  }

  // 释放当前漫画的 Blob 资源（不改变 currentComic，用于覆盖前清理）
  function releaseCurrentComic() {
    if (currentComic.value) {
      currentComic.value.images.forEach((img) => {
        if (img.data && img.data.startsWith("blob:")) {
          URL.revokeObjectURL(img.data);
        }
        img.data = undefined;
      });
    }
    imageLoadPromises.clear();
    requestTokens.clear();
    loadedImages.value = {};
  }

  // 清除当前漫画（释放所有 Blob URL）
  function clearComic() {
    releaseCurrentComic();
    currentComic.value = null;
    loadingProgress.value = 0;
    error.value = null;
  }

  // 清除所有状态（释放所有 Blob URL）
  function clearAll() {
    releaseCurrentComic();
    fileTrees.value = [];
    currentComic.value = null;
    isLoading.value = false;
    loadingProgress.value = 0;
    error.value = null;
  }

  return {
    // 状态
    fileTrees,
    currentComic,
    isLoading,
    loadingProgress,
    error,
    loadedImages,
    // 计算属性
    hasComic,
    imageCount,
    // 方法
    scanDirectory,
    loadChildren,
    removeFileTree,
    loadSavedDirectories,
    openComicFromFolder,
    openComicFromZip,
    openComic,
    loadImage,
    preloadImages,
    evictImage,
    clearComic,
    clearAll,
  };
});
