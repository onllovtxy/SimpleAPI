#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

// ======================= HTTP 请求（无 CORS） =======================

#[derive(Deserialize)]
struct HttpRequestPayload {
    method: Option<String>,
    url: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    headers: Option<HashMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    time: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    final_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

impl HttpResponse {
    fn err(msg: impl Into<String>, time: Option<u64>) -> Self {
        Self {
            status: None,
            status_text: None,
            headers: None,
            body: None,
            size: None,
            time,
            final_url: None,
            error: Some(msg.into()),
        }
    }
}

fn extract_charset(content_type: &str) -> Option<String> {
    for part in content_type.split(';').skip(1) {
        let trimmed = part.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim().eq_ignore_ascii_case("charset") {
                let val = v.trim().trim_matches('"').trim_matches('\'');
                if !val.is_empty() {
                    return Some(val.to_string());
                }
            }
        }
    }
    None
}

fn decode_body(bytes: &[u8], content_type: &str) -> String {
    if let Some(label) = extract_charset(content_type) {
        if let Some(enc) = encoding_rs::Encoding::for_label(label.as_bytes()) {
            let (cow, _, _) = enc.decode(bytes);
            return cow.into_owned();
        }
    }
    String::from_utf8_lossy(bytes).into_owned()
}

#[tauri::command]
async fn http_request(
    client: State<'_, reqwest::Client>,
    payload: Option<HttpRequestPayload>,
) -> Result<HttpResponse, String> {
    let started = Instant::now();
    let payload = payload.unwrap_or(HttpRequestPayload {
        method: None,
        url: None,
        headers: None,
        body: None,
    });

    let url = payload.url.unwrap_or_default();
    let url_lower = url.to_ascii_lowercase();
    if !(url_lower.starts_with("http://") || url_lower.starts_with("https://")) {
        return Ok(HttpResponse::err(
            "请输入以 http:// 或 https:// 开头的完整 URL",
            None,
        ));
    }

    let method_str = payload.method.unwrap_or_else(|| "GET".to_string());
    let method = match reqwest::Method::from_bytes(method_str.as_bytes()) {
        Ok(m) => m,
        Err(e) => return Ok(HttpResponse::err(format!("无效的请求方法: {e}"), None)),
    };

    let mut header_map = HeaderMap::new();
    if let Some(headers) = payload.headers {
        for (k, v) in headers {
            if let (Ok(name), Ok(val)) = (
                HeaderName::from_bytes(k.as_bytes()),
                HeaderValue::from_str(&v),
            ) {
                header_map.insert(name, val);
            }
        }
    }

    let mut req = client.request(method, &url).headers(header_map);
    if let Some(body) = payload.body {
        if !body.is_empty() {
            req = req.body(body);
        }
    }

    match req.send().await {
        Ok(res) => {
            let status = res.status().as_u16();
            let status_text = res
                .status()
                .canonical_reason()
                .unwrap_or("")
                .to_string();
            let final_url = res.url().to_string();

            let mut resp_headers = HashMap::new();
            let mut content_type = String::new();
            for (k, v) in res.headers() {
                if let Ok(val) = v.to_str() {
                    if k.as_str().eq_ignore_ascii_case("content-type") {
                        content_type = val.to_string();
                    }
                    resp_headers.insert(k.as_str().to_string(), val.to_string());
                }
            }

            match res.bytes().await {
                Ok(bytes) => {
                    let elapsed = started.elapsed().as_millis() as u64;
                    let size = bytes.len();
                    let body = decode_body(&bytes, &content_type);
                    Ok(HttpResponse {
                        status: Some(status),
                        status_text: Some(status_text),
                        headers: Some(resp_headers),
                        body: Some(body),
                        size: Some(size),
                        time: Some(elapsed),
                        final_url: Some(final_url),
                        error: None,
                    })
                }
                Err(e) => Ok(HttpResponse::err(
                    e.to_string(),
                    Some(started.elapsed().as_millis() as u64),
                )),
            }
        }
        Err(e) => Ok(HttpResponse::err(
            e.to_string(),
            Some(started.elapsed().as_millis() as u64),
        )),
    }
}

// ======================= 集合存储 =======================

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AppConfig {
    storage_dir: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CollectionEntry {
    file_path: String,
    name: String,
    data: Value,
}

#[derive(Serialize)]
struct InitResult {
    dir: String,
    collections: Vec<CollectionEntry>,
}

#[derive(Deserialize)]
struct CreatePayload {
    name: Option<String>,
    data: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavePayload {
    file_path: String,
    data: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenamePayload {
    file_path: String,
    name: String,
}

#[derive(Deserialize)]
struct SetDirPayload {
    files: Option<Vec<String>>,
}

#[derive(Serialize)]
struct FileMapping {
    from: String,
    to: String,
}

fn config_path() -> PathBuf {
    let base = dirs::config_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("simpleapi").join("config.json")
}

fn default_storage_dir() -> PathBuf {
    let docs = dirs::document_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    docs.join("postman")
}

fn read_config() -> AppConfig {
    fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_config(cfg: &AppConfig) {
    let path = config_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(cfg) {
        let _ = fs::write(path, json);
    }
}

fn migrate_legacy_collections(new_dir: &Path) {
    let Some(docs) = dirs::document_dir() else {
        return;
    };
    let legacy_dir = docs.join("SimpleAPI").join("Collections");
    if legacy_dir == new_dir || !legacy_dir.exists() {
        return;
    }
    let Ok(entries) = fs::read_dir(&legacy_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let src = entry.path();
        let is_json = src
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("json"))
            .unwrap_or(false);
        if !is_json {
            continue;
        }
        let stem = src
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Collection");
        let target = unique_path(new_dir, stem, ".json");
        if fs::rename(&src, &target).is_err() {
            let _ = fs::copy(&src, &target);
        }
    }
}

fn get_storage_dir() -> PathBuf {
    let mut cfg = read_config();
    let dir = cfg
        .storage_dir
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(default_storage_dir);
    let _ = fs::create_dir_all(&dir);
    if cfg.storage_dir.is_none() {
        migrate_legacy_collections(&dir);
        cfg.storage_dir = Some(dir.to_string_lossy().into_owned());
        write_config(&cfg);
    }
    dir
}

fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed: String = collapsed.chars().take(80).collect();
    if trimmed.is_empty() {
        "Collection".to_string()
    } else {
        trimmed
    }
}

fn unique_path(dir: &Path, base: &str, ext: &str) -> PathBuf {
    let mut p = dir.join(format!("{base}{ext}"));
    let mut i = 2u32;
    while p.exists() {
        p = dir.join(format!("{base} ({i}){ext}"));
        i += 1;
    }
    p
}

fn is_json_path(p: &str) -> bool {
    Path::new(p)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("json"))
        .unwrap_or(false)
}

#[tauri::command]
async fn store_init() -> Result<InitResult, String> {
    let dir = get_storage_dir();
    let mut handles = Vec::new();

    if let Ok(mut rd) = tokio::fs::read_dir(&dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let path = entry.path();
            let is_json = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("json"))
                .unwrap_or(false);
            if !is_json {
                continue;
            }
            handles.push(tokio::spawn(async move {
                let text = tokio::fs::read_to_string(&path).await.ok()?;
                let data: Value = serde_json::from_str(&text).ok()?;
                if !data.get("item").and_then(|v| v.as_array()).is_some() {
                    return None;
                }
                let name = data
                    .get("info")
                    .and_then(|i| i.get("name"))
                    .and_then(|n| n.as_str())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| {
                        path.file_stem()
                            .and_then(|s| s.to_str())
                            .unwrap_or("Collection")
                            .to_string()
                    });
                Some(CollectionEntry {
                    file_path: path.to_string_lossy().into_owned(),
                    name,
                    data,
                })
            }));
        }
    }

    let mut collections = Vec::new();
    for handle in handles {
        if let Ok(Some(item)) = handle.await {
            collections.push(item);
        }
    }
    collections.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    Ok(InitResult {
        dir: dir.to_string_lossy().into_owned(),
        collections,
    })
}

#[tauri::command]
async fn store_create(payload: CreatePayload) -> Result<Value, String> {
    let dir = get_storage_dir();
    let raw_name = payload
        .name
        .or_else(|| {
            payload
                .data
                .get("info")
                .and_then(|i| i.get("name"))
                .and_then(|n| n.as_str())
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| "Collection".to_string());
    let file_path = unique_path(&dir, &safe_file_name(&raw_name), ".json");
    match serde_json::to_string_pretty(&payload.data) {
        Ok(text) => match tokio::fs::write(&file_path, text).await {
            Ok(_) => Ok(serde_json::json!({
                "filePath": file_path.to_string_lossy().into_owned()
            })),
            Err(e) => Ok(serde_json::json!({ "error": e.to_string() })),
        },
        Err(e) => Ok(serde_json::json!({ "error": e.to_string() })),
    }
}

#[tauri::command]
async fn store_save(payload: SavePayload) -> Result<Value, String> {
    if payload.file_path.is_empty() || !is_json_path(&payload.file_path) {
        return Ok(serde_json::json!({ "error": "无效的集合文件路径" }));
    }
    let path = PathBuf::from(&payload.file_path);
    if let Some(parent) = path.parent() {
        let _ = tokio::fs::create_dir_all(parent).await;
    }
    match serde_json::to_string_pretty(&payload.data) {
        Ok(text) => match tokio::fs::write(&path, text).await {
            Ok(_) => Ok(serde_json::json!({ "ok": true })),
            Err(e) => Ok(serde_json::json!({ "error": e.to_string() })),
        },
        Err(e) => Ok(serde_json::json!({ "error": e.to_string() })),
    }
}

#[tauri::command]
async fn store_remove(file_path: String) -> Result<Value, String> {
    if !file_path.is_empty() && is_json_path(&file_path) {
        let _ = tokio::fs::remove_file(&file_path).await;
    }
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
async fn store_rename_file(payload: RenamePayload) -> Result<Value, String> {
    if payload.file_path.is_empty() || !is_json_path(&payload.file_path) {
        return Ok(serde_json::json!({ "error": "无效的集合文件路径" }));
    }
    let src = PathBuf::from(&payload.file_path);
    let dir = src.parent().unwrap_or_else(|| Path::new("."));
    let base = safe_file_name(&payload.name);
    let mut target = dir.join(format!("{base}.json"));
    if target != src {
        if target.exists() {
            target = unique_path(dir, &base, ".json");
        }
        if let Err(e) = tokio::fs::rename(&src, &target).await {
            return Ok(serde_json::json!({ "error": e.to_string() }));
        }
    }
    Ok(serde_json::json!({
        "filePath": target.to_string_lossy().into_owned()
    }))
}

#[tauri::command]
async fn store_set_dir(payload: Option<SetDirPayload>) -> Result<Value, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("选择集合存储目录")
        .pick_folder()
        .await;

    let Some(folder) = picked else {
        return Ok(serde_json::json!({ "canceled": true }));
    };

    let new_dir = folder.path().to_path_buf();
    let _ = fs::create_dir_all(&new_dir);
    let old_dir = get_storage_dir();
    let mut mapping = Vec::new();

    if new_dir != old_dir {
        if let Some(files) = payload.and_then(|p| p.files) {
            for file_path in files {
                let src = PathBuf::from(&file_path);
                if !src.exists() {
                    continue;
                }
                let base = src
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Collection");
                let target = unique_path(&new_dir, base, ".json");
                let moved = match tokio::fs::rename(&src, &target).await {
                    Ok(_) => true,
                    Err(_) => match tokio::fs::copy(&src, &target).await {
                        Ok(_) => {
                            let _ = tokio::fs::remove_file(&src).await;
                            true
                        }
                        Err(_) => false,
                    },
                };
                if moved {
                    mapping.push(FileMapping {
                        from: file_path,
                        to: target.to_string_lossy().into_owned(),
                    });
                }
            }
        }
    }

    let mut cfg = read_config();
    cfg.storage_dir = Some(new_dir.to_string_lossy().into_owned());
    write_config(&cfg);

    Ok(serde_json::json!({
        "dir": new_dir.to_string_lossy().into_owned(),
        "mapping": mapping
    }))
}

#[tauri::command]
async fn store_open_dir() -> Result<Value, String> {
    let dir = get_storage_dir();
    let _ = open::that_detached(&dir);
    Ok(serde_json::json!({ "ok": true }))
}

fn main() {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .expect("failed to build HTTP client");

    tauri::Builder::default()
        .manage(client)
        .invoke_handler(tauri::generate_handler![
            http_request,
            store_init,
            store_create,
            store_save,
            store_remove,
            store_rename_file,
            store_set_dir,
            store_open_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SimpleAPI");
}
