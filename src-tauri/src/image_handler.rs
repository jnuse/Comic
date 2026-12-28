use std::fs;
use std::path::Path;

/// 读取图片文件并返回二进制数据（用于 Blob URL）
/// 使用 BufReader 优化大文件读取性能
pub fn read_image_as_bytes(path: &str) -> Result<Vec<u8>, String> {
    use std::io::Read;

    let path_obj = Path::new(path);

    if !path_obj.exists() {
        return Err(format!("图片不存在: {}", path));
    }

    // 获取文件大小以预分配 Vec 容量
    let metadata = fs::metadata(path).map_err(|e| format!("无法获取文件信息: {}", e))?;
    let file_size = metadata.len() as usize;

    // 使用 BufReader 提高读取性能
    let file = fs::File::open(path).map_err(|e| format!("无法打开文件: {}", e))?;
    let mut reader = std::io::BufReader::with_capacity(8192 * 16, file); // 128KB 缓冲区

    // 预分配 Vec 容量避免多次重新分配
    let mut buffer = Vec::with_capacity(file_size);
    reader.read_to_end(&mut buffer).map_err(|e| format!("无法读取图片: {}", e))?;

    Ok(buffer)
}
