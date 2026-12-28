use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::AppHandle;
use tauri::Manager;

/// 文件级写锁：串行化所有「读-改-写」操作，避免并发覆盖丢数据
static FILE_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn io_lock() -> &'static Mutex<()> {
    FILE_IO_LOCK.get_or_init(|| Mutex::new(()))
}

/// 内存缓存，避免每次操作都读写磁盘。
/// 内部用 Arc 便于在阻塞线程中安全持有（`AppDataCache` 可 Clone）。
#[derive(Clone)]
pub struct AppDataCache(pub Arc<Mutex<Option<AppData>>>);

impl Default for AppDataCache {
    fn default() -> Self {
        Self(Arc::new(Mutex::new(None)))
    }
}

/// 阅读进度
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReadingProgress {
    #[serde(rename = "comicPath")]
    pub comic_path: String,
    #[serde(rename = "lastImageIndex")]
    pub last_image_index: usize,
    #[serde(rename = "scrollPosition")]
    pub scroll_position: f64,
    #[serde(rename = "offsetRatio", default)]
    pub offset_ratio: Option<f64>,
    #[serde(rename = "lastReadTime")]
    pub last_read_time: u64,
}

/// 书签
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Bookmark {
    pub id: String,
    #[serde(rename = "comicPath")]
    pub comic_path: String,
    #[serde(rename = "comicName")]
    pub comic_name: String,
    #[serde(rename = "imageIndex")]
    pub image_index: usize,
    #[serde(rename = "createdAt")]
    pub created_at: u64,
    pub note: Option<String>,
}

/// 设置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    #[serde(default = "default_theme")]
    pub theme: String, // "light" | "dark" | "system"
    /// 界面风格："quiet" | "paper" | "glass" | "dense"
    /// 与 theme 正交，旧数据缺少该字段时回落到 quiet
    #[serde(rename = "uiStyle", default = "default_ui_style")]
    pub ui_style: String,
    #[serde(rename = "zoomMode", default = "default_zoom_mode_value")]
    pub zoom_mode: String, // "fit-width" | "fit-height" | "original" | "custom"
    #[serde(rename = "customZoom", default = "default_custom_zoom")]
    pub custom_zoom: f64,
    // 兼容旧字段名 preloadCount
    #[serde(rename = "preloadPages", alias = "preloadCount", default = "default_preload_pages")]
    pub preload_pages: u32,
    #[serde(rename = "readerMode", default = "default_reader_mode")]
    pub reader_mode: String, // "embedded" | "fullscreen"
    #[serde(rename = "aspectRatio", default = "default_aspect_ratio")]
    pub aspect_ratio: String, // "auto" | "3:4" | "9:16" | "1:1" | "4:3" | "16:9" | "custom"
    #[serde(rename = "customAspectWidth", default = "default_aspect_width")]
    pub custom_aspect_width: u32,
    #[serde(rename = "customAspectHeight", default = "default_aspect_height")]
    pub custom_aspect_height: u32,
    #[serde(rename = "readingMode", default = "default_reading_mode")]
    pub reading_mode: String, // "original" | "manga" | "manhua"
    #[serde(rename = "pageTurnMode", default = "default_page_turn_mode")]
    pub page_turn_mode: String, // "scroll" | "paged"
    #[serde(rename = "imagesPerPage", default = "default_images_per_page")]
    pub images_per_page: u32, // 偶数，>= 2
    #[serde(rename = "gridRatio", default = "default_grid_ratio")]
    pub grid_ratio: String, // "auto" | "3:4" | "9:16" | "1:1" | "4:3" | "16:9"
}

fn default_theme() -> String {
    "system".to_string()
}

fn default_ui_style() -> String {
    "quiet".to_string()
}

fn default_zoom_mode_value() -> String {
    "fit-width".to_string()
}

fn default_custom_zoom() -> f64 {
    100.0
}

fn default_preload_pages() -> u32 {
    3
}

fn default_reading_mode() -> String {
    "original".to_string()
}

fn default_page_turn_mode() -> String {
    "scroll".to_string()
}

fn default_images_per_page() -> u32 {
    2
}

fn default_grid_ratio() -> String {
    "auto".to_string()
}

fn default_reader_mode() -> String {
    "embedded".to_string()
}

fn default_aspect_ratio() -> String {
    "auto".to_string()
}

fn default_aspect_width() -> u32 {
    3
}

fn default_aspect_height() -> u32 {
    4
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "system".to_string(),
            ui_style: "quiet".to_string(),
            zoom_mode: "fit-width".to_string(),
            custom_zoom: 100.0,
            preload_pages: 3,
            reader_mode: "embedded".to_string(),
            aspect_ratio: "auto".to_string(),
            custom_aspect_width: 3,
            custom_aspect_height: 4,
            reading_mode: "original".to_string(),
            page_turn_mode: "scroll".to_string(),
            images_per_page: 2,
            grid_ratio: "auto".to_string(),
        }
    }
}

/// 打开的目录树根节点
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenedDirectory {
    pub path: String,
    #[serde(rename = "openedAt")]
    pub opened_at: u64,
}

/// 应用数据
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppData {
    pub settings: Settings,
    pub progress: HashMap<String, ReadingProgress>,
    pub bookmarks: Vec<Bookmark>,
    #[serde(rename = "openedDirectories", default)]
    pub opened_directories: Vec<OpenedDirectory>,
}

/// 获取数据目录（用户配置目录，确保可写）
fn get_data_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_config_dir()
        .expect("无法获取应用配置目录")
}

/// 旧版本数据目录（resource_dir，用于迁移）
fn get_legacy_data_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .resource_dir()
        .expect("无法获取旧版程序目录")
}

/// 获取数据文件路径
fn get_data_file_path(app: &AppHandle) -> PathBuf {
    get_data_dir(app).join("comic_data.json")
}

/// 进度独立文件（写盘频繁，避免重写设置/书签/目录）
fn get_progress_file_path(app: &AppHandle) -> PathBuf {
    get_data_dir(app).join("comic_progress.json")
}

/// 获取旧版数据文件路径
fn get_legacy_data_file_path(app: &AppHandle) -> PathBuf {
    get_legacy_data_dir(app).join("comic_data.json")
}

/// 确保数据目录存在
fn ensure_data_dir(app: &AppHandle) -> Result<(), String> {
    let dir = get_data_dir(app);
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("无法创建数据目录: {}", e))?;
    }
    Ok(())
}

/// 加载应用数据（优先从缓存读取）
pub fn load_app_data(app: &AppHandle, cache: &AppDataCache) -> Result<AppData, String> {
    let guard = cache.0.lock().map_err(|e| format!("锁获取失败: {}", e))?;

    if let Some(data) = guard.as_ref() {
        return Ok(data.clone());
    }

    // 释放锁，避免在文件操作时持有锁
    drop(guard);

    let file_path = get_data_file_path(app);
    let legacy_file_path = get_legacy_data_file_path(app);

    let data = if file_path.exists() {
        // 新目录存在，直接读取
        let content = fs::read_to_string(&file_path)
            .map_err(|e| format!("无法读取数据文件: {}", e))?;
        serde_json::from_str(&content).map_err(|e| format!("无法解析数据: {}", e))?
    } else if legacy_file_path.exists() {
        // 旧目录存在，迁移数据
        let content = fs::read_to_string(&legacy_file_path)
            .map_err(|e| format!("无法读取旧版数据文件: {}", e))?;
        let data: AppData = serde_json::from_str(&content).map_err(|e| format!("无法解析旧版数据: {}", e))?;
        
        // 保存到新目录（此时锁已释放，不会死锁）
        save_app_data(app, cache, &data)?;
        
        // 删除旧数据文件
        if let Err(e) = fs::remove_file(&legacy_file_path) {
            eprintln!("警告：无法删除旧数据文件: {}", e);
        }
        
        data
    } else {
        // 都不存在，返回默认值
        AppData::default()
    };

    // 重新获取锁并更新缓存
    let mut guard = cache.0.lock().map_err(|e| format!("锁获取失败: {}", e))?;
    *guard = Some(data.clone());
    Ok(data)
}

/// 原子写入：写临时文件 + rename，防止崩溃时数据损坏。
/// 临时文件名带随机后缀，避免并发写入时互相覆盖。
fn atomic_write(file_path: &PathBuf, content: &str) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);

    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut tmp_name = file_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "data".to_string());
    tmp_name.push_str(&format!(".{}.{}.tmp", std::process::id(), seq));
    let tmp_path = file_path.with_file_name(tmp_name);

    fs::write(&tmp_path, content).map_err(|e| format!("无法写入临时文件: {}", e))?;
    if let Err(e) = fs::rename(&tmp_path, file_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("无法重命名临时文件: {}", e));
    }
    Ok(())
}

/// 保存应用数据（更新缓存 + 原子写盘）
pub fn save_app_data(app: &AppHandle, cache: &AppDataCache, data: &AppData) -> Result<(), String> {
    ensure_data_dir(app)?;

    // 更新缓存
    let mut guard = cache.0.lock().map_err(|e| format!("锁获取失败: {}", e))?;
    *guard = Some(data.clone());
    drop(guard);

    // 原子写盘（串行化，避免与其它写入并发互相覆盖）
    let _io = io_lock().lock().map_err(|e| format!("锁获取失败: {}", e))?;
    let file_path = get_data_file_path(app);
    let content = serde_json::to_string_pretty(data)
        .map_err(|e| format!("无法序列化数据: {}", e))?;
    atomic_write(&file_path, &content)
}

/// 读取进度文件（不存在则返回空）
fn read_progress_file(app: &AppHandle) -> Result<HashMap<String, ReadingProgress>, String> {
    let file_path = get_progress_file_path(app);
    if !file_path.exists() {
        return Ok(HashMap::new());
    }
    let content = fs::read_to_string(&file_path)
        .map_err(|e| format!("无法读取进度文件: {}", e))?;
    serde_json::from_str(&content).map_err(|e| format!("无法解析进度: {}", e))
}

/// 原子写入进度文件
fn write_progress_file(app: &AppHandle, progress: &HashMap<String, ReadingProgress>) -> Result<(), String> {
    ensure_data_dir(app)?;
    let content = serde_json::to_string_pretty(progress)
        .map_err(|e| format!("无法序列化进度: {}", e))?;
    atomic_write(&get_progress_file_path(app), &content)
}

/// 保存阅读进度（写入独立文件）
pub fn save_progress(app: &AppHandle, _cache: &AppDataCache, progress: ReadingProgress) -> Result<(), String> {
    // 串行化读-改-写，避免并发覆盖
    let _io = io_lock().lock().map_err(|e| format!("锁获取失败: {}", e))?;
    let mut map = read_progress_file(app)?;
    map.insert(progress.comic_path.clone(), progress);
    write_progress_file(app, &map)
}

/// 获取阅读进度
pub fn get_progress(app: &AppHandle, cache: &AppDataCache, comic_path: &str) -> Result<Option<ReadingProgress>, String> {
    // 优先读独立进度文件，若为空则回退旧版合并文件
    let map = read_progress_file(app)?;
    if !map.is_empty() {
        return Ok(map.get(comic_path).cloned());
    }

    // 独立文件为空：尝试从旧版合并文件迁移
    // 注意：不要在此处持 io_lock，因为 save_app_data 内部会获取同一把锁
    let data = load_app_data(app, cache)?;
    if data.progress.is_empty() {
        return Ok(None);
    }

    let migrated = data.progress;
    {
        let _io = io_lock().lock().map_err(|e| format!("锁获取失败: {}", e))?;
        // 再次确认文件仍为空，避免覆盖并发写入的新数据
        if read_progress_file(app)?.is_empty() {
            write_progress_file(app, &migrated)?;
        }
    }

    Ok(migrated.get(comic_path).cloned())
}

/// 添加书签
pub fn add_bookmark(app: &AppHandle, cache: &AppDataCache, bookmark: Bookmark) -> Result<(), String> {
    let mut data = load_app_data(app, cache)?;

    let exists = data.bookmarks.iter().any(|b| {
        b.comic_path == bookmark.comic_path && b.image_index == bookmark.image_index
    });

    if !exists {
        data.bookmarks.push(bookmark);
        save_app_data(app, cache, &data)?;
    }

    Ok(())
}

/// 删除书签
pub fn remove_bookmark(app: &AppHandle, cache: &AppDataCache, bookmark_id: &str) -> Result<(), String> {
    let mut data = load_app_data(app, cache)?;
    data.bookmarks.retain(|b| b.id != bookmark_id);
    save_app_data(app, cache, &data)
}

/// 获取所有书签
pub fn get_bookmarks(app: &AppHandle, cache: &AppDataCache) -> Result<Vec<Bookmark>, String> {
    let data = load_app_data(app, cache)?;
    Ok(data.bookmarks)
}

/// 保存设置
pub fn save_settings(app: &AppHandle, cache: &AppDataCache, settings: Settings) -> Result<(), String> {
    let mut data = load_app_data(app, cache)?;
    data.settings = settings;
    save_app_data(app, cache, &data)
}

/// 获取设置
pub fn get_settings(app: &AppHandle, cache: &AppDataCache) -> Result<Settings, String> {
    let data = load_app_data(app, cache)?;
    Ok(data.settings)
}

/// 保存打开的目录
pub fn save_opened_directory(app: &AppHandle, cache: &AppDataCache, path: &str) -> Result<(), String> {
    let mut data = load_app_data(app, cache)?;
    
    // 如果路径已存在，先移除
    data.opened_directories.retain(|d| d.path != path);
    
    // 添加到列表开头
    data.opened_directories.insert(0, OpenedDirectory {
        path: path.to_string(),
        opened_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64,
    });
    
    // 限制最多保存 10 个目录
    if data.opened_directories.len() > 10 {
        data.opened_directories.truncate(10);
    }
    
    save_app_data(app, cache, &data)
}

/// 移除打开的目录
pub fn remove_opened_directory(app: &AppHandle, cache: &AppDataCache, path: &str) -> Result<(), String> {
    let mut data = load_app_data(app, cache)?;
    data.opened_directories.retain(|d| d.path != path);
    save_app_data(app, cache, &data)
}

/// 获取所有打开的目录
pub fn get_opened_directories(app: &AppHandle, cache: &AppDataCache) -> Result<Vec<OpenedDirectory>, String> {
    let data = load_app_data(app, cache)?;
    Ok(data.opened_directories)
}

/// 清理孤儿数据：漫画文件/目录已不存在的进度与书签。
///
/// 数据随漫画的生命周期存在：漫画本身被删除或移动后，
/// 对应的进度与书签就没有意义，启动时顺带清理。
/// 返回 (清理的进度数, 清理的书签数)。
pub fn prune_orphan_data(
    app: &AppHandle,
    cache: &AppDataCache,
) -> Result<(usize, usize), String> {
    let exists = |path: &str| std::path::Path::new(path).exists();

    // 1) 进度：独立文件中按 comicPath 过滤
    let removed_progress = {
        let _io = io_lock().lock().map_err(|e| format!("锁获取失败: {}", e))?;
        let map = read_progress_file(app)?;
        let before = map.len();
        let kept: HashMap<String, ReadingProgress> = map
            .into_iter()
            .filter(|(path, _)| exists(path))
            .collect();
        let removed = before - kept.len();
        if removed > 0 {
            write_progress_file(app, &kept)?;
        }
        removed
    };

    // 2) 书签
    let mut data = load_app_data(app, cache)?;
    let before_bookmarks = data.bookmarks.len();
    data.bookmarks.retain(|b| exists(&b.comic_path));
    let removed_bookmarks = before_bookmarks - data.bookmarks.len();

    // 3) 打开目录中也不存在的记录
    let before_dirs = data.opened_directories.len();
    data.opened_directories.retain(|d| exists(&d.path));
    let removed_dirs = before_dirs - data.opened_directories.len();

    if removed_bookmarks > 0 || removed_dirs > 0 {
        save_app_data(app, cache, &data)?;
    }

    Ok((removed_progress, removed_bookmarks))
}
