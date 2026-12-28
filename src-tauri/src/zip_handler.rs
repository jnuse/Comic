use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{BufReader, Cursor, Read};
use std::path::Path;
use std::sync::{Arc, Mutex};
use zip::ZipArchive;
use lru::LruCache;
use std::num::NonZeroUsize;

use crate::file_system::is_image_file;

/// ZIP 句柄缓存：使用 LRU 缓存保留最近使用的 5 个 ZIP。
/// 内部用 Arc 便于在阻塞线程中安全持有（`ZipCache` 可 Clone）。
#[derive(Clone)]
pub struct ZipCache(pub Arc<Mutex<LruCache<String, ZipArchive<BufReader<File>>>>>);

impl Default for ZipCache {
    fn default() -> Self {
        Self(Arc::new(Mutex::new(LruCache::new(NonZeroUsize::new(5).unwrap()))))
    }
}

/// ZIP 内图片信息
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZipImageInfo {
    pub index: usize,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

/// 打开或取出缓存中的 ZIP
fn with_archive<T>(
    zip_path: &str,
    cache: &ZipCache,
    f: impl FnOnce(&mut ZipArchive<BufReader<File>>) -> Result<T, String>,
) -> Result<T, String> {
    let path = Path::new(zip_path);

    if !path.exists() {
        return Err(format!("ZIP 文件不存在: {}", zip_path));
    }

    let mut guard = cache.0.lock().map_err(|e| format!("锁获取失败: {}", e))?;

    if !guard.contains(&zip_path.to_string()) {
        let file = File::open(path).map_err(|e| format!("无法打开文件: {}", e))?;
        let archive = ZipArchive::new(BufReader::new(file))
            .map_err(|e| format!("无法读取 ZIP: {}", e))?;
        guard.put(zip_path.to_string(), archive);
    }

    let archive = guard.get_mut(&zip_path.to_string()).unwrap();
    f(archive)
}

/// 从 ZIP 条目读取图片尺寸：只读文件头（最多 128KB），避免整图解压
fn dimensions_of_zip_entry<R: Read>(reader: &mut R) -> Option<(u32, u32)> {
    const HEADER_LIMIT: usize = 128 * 1024;

    let mut head = Vec::with_capacity(4096);
    // 用 &mut *reader 借用而不是移动，保留后续读取能力
    (&mut *reader).take(HEADER_LIMIT as u64).read_to_end(&mut head).ok()?;

    // 先尝试从已读头部解析
    if let Some(dim) = image::ImageReader::new(Cursor::new(&head))
        .with_guessed_format()
        .ok()
        .and_then(|r| r.into_dimensions().ok())
    {
        return Some(dim);
    }

    // 头部不足（极少见），继续读完剩余数据再试
    let mut rest = Vec::new();
    reader.read_to_end(&mut rest).ok()?;
    head.extend_from_slice(&rest);

    image::ImageReader::new(Cursor::new(&head))
        .with_guessed_format()
        .ok()?
        .into_dimensions()
        .ok()
}

/// 获取 ZIP 文件中的图片列表（含尺寸，一次完成）。
/// 复用 ZipCache，避免每次打开都重新解析中央目录。
pub fn get_zip_image_list(zip_path: &str, cache: &ZipCache) -> Result<Vec<ZipImageInfo>, String> {
    let mut images = with_archive(zip_path, cache, |archive| {
        let mut images: Vec<ZipImageInfo> = Vec::new();

        for i in 0..archive.len() {
            let mut file = match archive.by_index(i) {
                Ok(f) => f,
                Err(_) => continue,
            };

            // zip 9: name() 返回 ZipResult<Cow<'_, str>>
            let file_path = match file.name() {
                Ok(n) => n.to_string(),
                Err(_) => continue,
            };

            if file.is_dir() {
                continue;
            }

            let file_path_obj = Path::new(&file_path);

            if let Some(name) = file_path_obj.file_name() {
                let name_str = name.to_string_lossy().to_string();
                if name_str.starts_with('.') || name_str.starts_with("__MACOSX") {
                    continue;
                }
            }

            // 检查是否为图片文件
            if is_image_file(file_path_obj) {
                let name = file_path_obj
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| file_path.clone());

                let size = file.size();
                let dimensions = dimensions_of_zip_entry(&mut file);

                images.push(ZipImageInfo {
                    index: i,
                    name,
                    path: file_path,
                    size,
                    width: dimensions.map(|(w, _)| w),
                    height: dimensions.map(|(_, h)| h),
                });
            }
        }

        Ok(images)
    })?;

    // 自然排序
    images.sort_by(|a, b| natord::compare(&a.name, &b.name));

    // 重新分配索引
    for (i, img) in images.iter_mut().enumerate() {
        img.index = i;
    }

    Ok(images)
}

/// 从 ZIP 文件中读取指定图片的二进制数据（用于 Blob URL）
pub fn read_zip_image_bytes(zip_path: &str, image_path: &str, cache: &ZipCache) -> Result<Vec<u8>, String> {
    with_archive(zip_path, cache, |archive| {
        let mut zip_file = archive
            .by_name(image_path)
            .map_err(|e| format!("无法找到图片: {}", e))?;

        let mut buffer = Vec::with_capacity(zip_file.size() as usize);
        zip_file
            .read_to_end(&mut buffer)
            .map_err(|e| format!("无法读取图片数据: {}", e))?;

        Ok(buffer)
    })
}
