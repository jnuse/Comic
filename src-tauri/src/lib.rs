mod file_system;
mod image_handler;
mod storage;
mod zip_handler;

use file_system::{FileNode, DirectoryImageInfo, scan_directory, get_images_with_dimensions};
use image_handler::read_image_as_bytes;
use storage::{
    AppData, AppDataCache, Bookmark, ReadingProgress, Settings, OpenedDirectory,
    load_app_data, save_progress, get_progress,
    add_bookmark, remove_bookmark, get_bookmarks,
    save_settings, get_settings,
    save_opened_directory, remove_opened_directory, get_opened_directories,
    prune_orphan_data,
};
use zip_handler::{ZipCache, ZipImageInfo, get_zip_image_list, read_zip_image_bytes};
use tauri::AppHandle;

// ============== 文件系统命令 ==============

/// 扫描目录（后台线程执行，避免阻塞主线程）
#[tauri::command]
async fn cmd_scan_directory(path: String, max_depth: u32) -> Result<FileNode, String> {
    tokio::task::spawn_blocking(move || scan_directory(&path, 0, max_depth))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 获取目录中的图片列表及尺寸（一次 IPC 完成）
#[tauri::command]
async fn cmd_get_directory_images_with_dimensions(path: String) -> Result<Vec<DirectoryImageInfo>, String> {
    tokio::task::spawn_blocking(move || get_images_with_dimensions(&path))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

// ============== ZIP 命令 ==============

/// 获取 ZIP 中的图片列表（含尺寸）。复用 ZipCache，避免重复解析中央目录。
#[tauri::command]
async fn cmd_get_zip_images(path: String, cache: tauri::State<'_, ZipCache>) -> Result<Vec<ZipImageInfo>, String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || get_zip_image_list(&path, &cache))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 读取 ZIP 中的图片为二进制数据（用于 Blob URL）
#[tauri::command]
async fn cmd_read_zip_image_bytes(zip_path: String, image_path: String, cache: tauri::State<'_, ZipCache>) -> Result<Vec<u8>, String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || read_zip_image_bytes(&zip_path, &image_path, &cache))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

// ============== 图片命令 ==============

/// 读取图片为二进制数据（用于 Blob URL），在后台线程执行
#[tauri::command]
async fn cmd_read_image_bytes(path: String) -> Result<Vec<u8>, String> {
    tokio::task::spawn_blocking(move || read_image_as_bytes(&path))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

// ============== 存储命令 ==============

/// 保存阅读进度（写盘在后台线程执行）
#[tauri::command]
async fn cmd_save_progress(app: AppHandle, cache: tauri::State<'_, AppDataCache>, progress: ReadingProgress) -> Result<(), String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || save_progress(&app, &cache, progress))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 获取阅读进度
#[tauri::command]
async fn cmd_get_progress(app: AppHandle, cache: tauri::State<'_, AppDataCache>, comic_path: String) -> Result<Option<ReadingProgress>, String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || get_progress(&app, &cache, &comic_path))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 添加书签
#[tauri::command]
async fn cmd_add_bookmark(app: AppHandle, cache: tauri::State<'_, AppDataCache>, bookmark: Bookmark) -> Result<(), String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || add_bookmark(&app, &cache, bookmark))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 删除书签
#[tauri::command]
async fn cmd_remove_bookmark(app: AppHandle, cache: tauri::State<'_, AppDataCache>, bookmark_id: String) -> Result<(), String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || remove_bookmark(&app, &cache, &bookmark_id))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 获取所有书签
#[tauri::command]
async fn cmd_get_bookmarks(app: AppHandle, cache: tauri::State<'_, AppDataCache>) -> Result<Vec<Bookmark>, String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || get_bookmarks(&app, &cache))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 保存设置
#[tauri::command]
async fn cmd_save_settings(app: AppHandle, cache: tauri::State<'_, AppDataCache>, settings: Settings) -> Result<(), String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || save_settings(&app, &cache, settings))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 获取设置
#[tauri::command]
async fn cmd_get_settings(app: AppHandle, cache: tauri::State<'_, AppDataCache>) -> Result<Settings, String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || get_settings(&app, &cache))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 保存打开的目录
#[tauri::command]
async fn cmd_save_opened_directory(app: AppHandle, cache: tauri::State<'_, AppDataCache>, path: String) -> Result<(), String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || save_opened_directory(&app, &cache, &path))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 移除打开的目录
#[tauri::command]
async fn cmd_remove_opened_directory(app: AppHandle, cache: tauri::State<'_, AppDataCache>, path: String) -> Result<(), String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || remove_opened_directory(&app, &cache, &path))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 获取所有打开的目录
#[tauri::command]
async fn cmd_get_opened_directories(app: AppHandle, cache: tauri::State<'_, AppDataCache>) -> Result<Vec<OpenedDirectory>, String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || get_opened_directories(&app, &cache))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 加载所有应用数据
#[tauri::command]
async fn cmd_load_app_data(app: AppHandle, cache: tauri::State<'_, AppDataCache>) -> Result<AppData, String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || load_app_data(&app, &cache))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

/// 清理孤儿数据：漫画已不存在的进度与书签
#[tauri::command]
async fn cmd_prune_orphan_data(app: AppHandle, cache: tauri::State<'_, AppDataCache>) -> Result<(usize, usize), String> {
    let cache = cache.inner().clone();
    tokio::task::spawn_blocking(move || prune_orphan_data(&app, &cache))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ZipCache::default())
        .manage(AppDataCache::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            // 文件系统
            cmd_scan_directory,
            cmd_get_directory_images_with_dimensions,
            // ZIP
            cmd_get_zip_images,
            cmd_read_zip_image_bytes,
            // 图片
            cmd_read_image_bytes,
            // 存储
            cmd_save_progress,
            cmd_get_progress,
            cmd_add_bookmark,
            cmd_remove_bookmark,
            cmd_get_bookmarks,
            cmd_save_settings,
            cmd_get_settings,
            cmd_save_opened_directory,
            cmd_remove_opened_directory,
            cmd_get_opened_directories,
            cmd_load_app_data,
            cmd_prune_orphan_data,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
