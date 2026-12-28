use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

use super::feed::{resolve_custom_beta_feed_url, resolve_custom_feed_url};
use super::semver::normalize_version;
use super::win_http::format_reqwest_error;

const UPDATE_TEMP_DIR_NAME: &str = "HappyToolUpdate";
pub const ENV_UPDATE_DRY_RUN: &str = "HAPPYTOOL_UPDATE_DRY_RUN";

static UPDATE_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
static UPDATE_CANCEL_FLAG: AtomicBool = AtomicBool::new(false);

struct UpdateInProgressGuard;

impl Drop for UpdateInProgressGuard {
    fn drop(&mut self) {
        UPDATE_IN_PROGRESS.store(false, Ordering::SeqCst);
        UPDATE_CANCEL_FLAG.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadProgress {
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: f64,
    pub speed_bps: f64,
    pub stage: String, // "downloading" | "installing"
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    pub status: String, // "installing" | "dev_downloaded" | "cancelled"
    pub installer_path: Option<String>,
    pub message: Option<String>,
}

pub fn is_dry_run_enabled() -> bool {
    std::env::var(ENV_UPDATE_DRY_RUN)
        .ok()
        .map(|v| {
            let low = v.trim().to_ascii_lowercase();
            low == "1" || low == "true" || low == "yes"
        })
        .unwrap_or(false)
}

pub fn is_allowed_download_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    if lower.starts_with("https://github.com/")
        || lower.starts_with("https://api.github.com/")
        || lower.starts_with("https://objects.githubusercontent.com/")
        || lower.starts_with("https://release-assets.githubusercontent.com/")
    {
        return true;
    }

    let local_mock_allowed = cfg!(debug_assertions)
        || resolve_custom_feed_url().is_some()
        || resolve_custom_beta_feed_url().is_some();
    if local_mock_allowed
        && (lower.starts_with("http://127.0.0.1:") || lower.starts_with("http://localhost:"))
    {
        return true;
    }

    false
}

pub fn sanitize_asset_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("HappyTool-Update-Setup.exe");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "HappyTool-Update-Setup.exe".to_string()
    } else {
        cleaned
    }
}

pub fn update_temp_dir() -> PathBuf {
    std::env::temp_dir().join(UPDATE_TEMP_DIR_NAME)
}

pub fn cleanup_old_updates() {
    let dir = update_temp_dir();
    if dir.exists() {
        let _ = fs::remove_dir_all(&dir);
    }
}

pub fn request_cancel_update() {
    UPDATE_CANCEL_FLAG.store(true, Ordering::SeqCst);
}

pub async fn download_and_install(
    app: &AppHandle,
    client: &reqwest::Client,
    current_version: &str,
    download_url: String,
    asset_name: String,
    expected_size: Option<u64>,
) -> Result<UpdateInstallResult, String> {
    if !is_allowed_download_url(&download_url) {
        return Err("Blocked untrusted update download URL.".to_string());
    }

    if UPDATE_IN_PROGRESS
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("An update is already in progress.".to_string());
    }
    UPDATE_CANCEL_FLAG.store(false, Ordering::SeqCst);
    let _guard = UpdateInProgressGuard;

    let temp_dir = update_temp_dir();
    if temp_dir.exists() {
        let _ = fs::remove_dir_all(&temp_dir);
    }
    fs::create_dir_all(&temp_dir)
        .map_err(|e| format!("Failed to prepare update directory: {}", e))?;

    let safe_name = sanitize_asset_filename(&asset_name);
    let installer_path = temp_dir.join(&safe_name);
    let partial_path = temp_dir.join(format!("{}.part", safe_name));
    let ua = format!("HappyTool-Tauri/{}", normalize_version(current_version));
    let started_at = Instant::now();

    let downloaded_bytes = match client
        .get(&download_url)
        .header(reqwest::header::USER_AGENT, &ua)
        .header(reqwest::header::ACCEPT, "application/octet-stream")
        .send()
        .await
    {
        Ok(mut response) => {
            if !response.status().is_success() {
                return Err(format!(
                    "Failed to download update asset (HTTP {})",
                    response.status().as_u16()
                ));
            }

            let total_bytes = response.content_length().or(expected_size);
            let mut file = tokio::fs::File::create(&partial_path)
                .await
                .map_err(|e| format!("Failed to create temporary installer file: {}", e))?;

            let mut downloaded: u64 = 0;
            let mut last_emit = Instant::now() - Duration::from_millis(200);

            let _ = app.emit(
                "update-download-progress",
                UpdateDownloadProgress {
                    downloaded_bytes: 0,
                    total_bytes,
                    percent: 0.0,
                    speed_bps: 0.0,
                    stage: "downloading".to_string(),
                },
            );

            loop {
                if UPDATE_CANCEL_FLAG.load(Ordering::SeqCst) {
                    drop(file);
                    let _ = tokio::fs::remove_file(&partial_path).await;
                    return Ok(UpdateInstallResult {
                        status: "cancelled".to_string(),
                        installer_path: None,
                        message: Some("Update download cancelled.".to_string()),
                    });
                }

                let chunk_opt = response.chunk().await.map_err(|e| {
                    format!("Download interrupted: {}", format_reqwest_error(&e))
                })?;

                let Some(chunk) = chunk_opt else {
                    break;
                };

                file.write_all(&chunk)
                    .await
                    .map_err(|e| format!("Failed to write update chunk: {}", e))?;
                downloaded += chunk.len() as u64;

                if last_emit.elapsed() >= Duration::from_millis(80) {
                    let elapsed_secs = started_at.elapsed().as_secs_f64().max(0.001);
                    let speed_bps = downloaded as f64 / elapsed_secs;
                    let percent = match total_bytes {
                        Some(total) if total > 0 => {
                            ((downloaded as f64 / total as f64) * 100.0).min(99.9)
                        }
                        _ => 0.0,
                    };
                    let _ = app.emit(
                        "update-download-progress",
                        UpdateDownloadProgress {
                            downloaded_bytes: downloaded,
                            total_bytes,
                            percent,
                            speed_bps,
                            stage: "downloading".to_string(),
                        },
                    );
                    last_emit = Instant::now();
                }
            }

            file.flush()
                .await
                .map_err(|e| format!("Failed to flush downloaded installer: {}", e))?;
            drop(file);
            downloaded
        }
        Err(primary_err) => {
            let primary_msg = format_reqwest_error(&primary_err);

            #[cfg(windows)]
            if download_url.trim().starts_with("https://") {
                let app_clone = app.clone();
                let maybe_dl = super::win_http::download_file_via_windows_proxy(
                    &download_url,
                    &ua,
                    &partial_path,
                    600,
                    &UPDATE_CANCEL_FLAG,
                    move |dl, tot, _pct| {
                        let resolved_total = tot.or(expected_size);
                        let elapsed_secs = started_at.elapsed().as_secs_f64().max(0.001);
                        let speed_bps = dl as f64 / elapsed_secs;
                        let percent = match resolved_total {
                            Some(t) if t > 0 => ((dl as f64 / t as f64) * 100.0).min(99.9),
                            _ => 0.0,
                        };
                        let _ = app_clone.emit(
                            "update-download-progress",
                            UpdateDownloadProgress {
                                downloaded_bytes: dl,
                                total_bytes: resolved_total,
                                percent,
                                speed_bps,
                                stage: "downloading".to_string(),
                            },
                        );
                    },
                )
                .await
                .map_err(|fallback_err| {
                    format!(
                        "Failed to start update download: {} (Windows proxy fallback failed: {})",
                        primary_msg, fallback_err
                    )
                })?;

                match maybe_dl {
                    Some(dl) => dl,
                    None => {
                        let _ = tokio::fs::remove_file(&partial_path).await;
                        return Ok(UpdateInstallResult {
                            status: "cancelled".to_string(),
                            installer_path: None,
                            message: Some("Update download cancelled.".to_string()),
                        });
                    }
                }
            } else {
                return Err(format!("Failed to start update download: {}", primary_msg));
            }

            #[cfg(not(windows))]
            {
                return Err(format!("Failed to start update download: {}", primary_msg));
            }
        }
    };

    if downloaded_bytes == 0 {
        let _ = tokio::fs::remove_file(&partial_path).await;
        return Err("Downloaded update file is empty.".to_string());
    }

    if let Some(expected) = expected_size.filter(|&s| s > 0) {
        if downloaded_bytes != expected {
            let _ = tokio::fs::remove_file(&partial_path).await;
            return Err(format!(
                "Downloaded file size mismatch ({} / {} bytes).",
                downloaded_bytes, expected
            ));
        }
    }

    tokio::fs::rename(&partial_path, &installer_path)
        .await
        .map_err(|e| format!("Failed to finalize downloaded installer: {}", e))?;

    let elapsed_secs = started_at.elapsed().as_secs_f64().max(0.001);
    let _ = app.emit(
        "update-download-progress",
        UpdateDownloadProgress {
            downloaded_bytes,
            total_bytes: Some(downloaded_bytes),
            percent: 100.0,
            speed_bps: downloaded_bytes as f64 / elapsed_secs,
            stage: "installing".to_string(),
        },
    );

    if cfg!(debug_assertions) || is_dry_run_enabled() {
        let path_str = installer_path.to_string_lossy().to_string();
        return Ok(UpdateInstallResult {
            status: "dev_downloaded".to_string(),
            installer_path: Some(path_str.clone()),
            message: Some(format!(
                "Dev/dry-run guard: installer downloaded to {}",
                path_str
            )),
        });
    }

    launch_windows_installer_and_exit(app, &installer_path)?;

    Ok(UpdateInstallResult {
        status: "installing".to_string(),
        installer_path: Some(installer_path.to_string_lossy().to_string()),
        message: Some("Installing update and restarting HappyTool...".to_string()),
    })
}

#[cfg(target_os = "windows")]
fn launch_windows_installer_and_exit(app: &AppHandle, installer_path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Failed to resolve current executable path: {}", e))?;
    let current_pid = std::process::id();

    let installer_str = installer_path.to_string_lossy().to_string();
    let exe_str = current_exe.to_string_lossy().to_string();
    let is_msi = installer_str.to_ascii_lowercase().ends_with(".msi");

    let script_path = update_temp_dir().join("apply_update.ps1");
    let escaped_installer = installer_str.replace('\'', "''");
    let escaped_exe = exe_str.replace('\'', "''");

    let ps_script = if is_msi {
        format!(
            r#"$ErrorActionPreference = 'SilentlyContinue'
$pidToWait = {pid}
for ($i = 0; $i -lt 80; $i++) {{
    if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) {{ break }}
    Start-Sleep -Milliseconds 250
}}
Start-Process -FilePath 'msiexec.exe' -ArgumentList '/i','{installer}','/passive','/norestart' -Wait
if (Test-Path '{exe}') {{
    Start-Process -FilePath '{exe}'
}}
"#,
            pid = current_pid,
            installer = escaped_installer,
            exe = escaped_exe,
        )
    } else {
        // Tauri v2 NSIS supports /P (passive progress), /UPDATE (in-place), /R (auto-relaunch)
        format!(
            r#"$ErrorActionPreference = 'SilentlyContinue'
$pidToWait = {pid}
for ($i = 0; $i -lt 80; $i++) {{
    if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) {{ break }}
    Start-Sleep -Milliseconds 250
}}
Start-Process -FilePath '{installer}' -ArgumentList '/P','/UPDATE','/R'
"#,
            pid = current_pid,
            installer = escaped_installer,
        )
    };

    fs::write(&script_path, ps_script)
        .map_err(|e| format!("Failed to write update helper script: {}", e))?;

    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-File",
        &script_path.to_string_lossy(),
    ]);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);
    cmd.spawn()
        .map_err(|e| format!("Failed to launch installer process: {}", e))?;

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(180)).await;
        app_handle.exit(0);
    });

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn launch_windows_installer_and_exit(app: &AppHandle, installer_path: &Path) -> Result<(), String> {
    let target = installer_path.to_string_lossy().to_string();
    open::that(&target).map_err(|e| format!("Failed to open update installer: {}", e))?;
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(180)).await;
        app_handle.exit(0);
    });
    Ok(())
}
