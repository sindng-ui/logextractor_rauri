pub mod feed;
pub mod installer;
pub mod semver;
pub mod win_http;

#[cfg(test)]
mod tests;

use std::sync::OnceLock;
use std::time::Duration;
use tauri::AppHandle;

pub use feed::{UpdateChannel, UpdateCheckResult};
pub use installer::{cleanup_old_updates, UpdateDownloadProgress, UpdateInstallResult};

static CHECK_HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
static DOWNLOAD_HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn build_http_client(
    connect_timeout_secs: u64,
    timeout_secs: u64,
) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(connect_timeout_secs))
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {}", e))
}

fn shared_check_client() -> Result<&'static reqwest::Client, String> {
    if let Some(c) = CHECK_HTTP_CLIENT.get() {
        return Ok(c);
    }
    let created = build_http_client(6, 10)?;
    let _ = CHECK_HTTP_CLIENT.set(created);
    CHECK_HTTP_CLIENT
        .get()
        .ok_or_else(|| "Failed to initialize update check HTTP client".to_string())
}

fn shared_download_client() -> Result<&'static reqwest::Client, String> {
    if let Some(c) = DOWNLOAD_HTTP_CLIENT.get() {
        return Ok(c);
    }
    let created = build_http_client(10, 600)?;
    let _ = DOWNLOAD_HTTP_CLIENT.set(created);
    DOWNLOAD_HTTP_CLIENT
        .get()
        .ok_or_else(|| "Failed to initialize update download HTTP client".to_string())
}

#[tauri::command]
pub fn get_app_version(app: AppHandle) -> String {
    feed::resolve_current_version(&app.package_info().version.to_string())
}

#[tauri::command]
pub async fn check_app_update(
    app: AppHandle,
    etag: Option<String>,
    channel: Option<String>,
) -> Result<UpdateCheckResult, String> {
    let current_version = feed::resolve_current_version(&app.package_info().version.to_string());
    let parsed_channel = UpdateChannel::parse_lossy(channel.as_deref());
    let client = shared_check_client()?;
    let is_dev_mode = cfg!(debug_assertions);

    feed::check_latest_release(
        client,
        &current_version,
        parsed_channel,
        etag.as_deref(),
        is_dev_mode,
    )
    .await
}

#[tauri::command]
pub async fn check_stable_rollback(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let current_version = feed::resolve_current_version(&app.package_info().version.to_string());
    let client = shared_check_client()?;
    let is_dev_mode = cfg!(debug_assertions);

    feed::check_stable_rollback_release(client, &current_version, is_dev_mode).await
}

#[tauri::command]
pub async fn cancel_app_update() -> Result<(), String> {
    installer::request_cancel_update();
    Ok(())
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
    expected_size: Option<u64>,
) -> Result<UpdateInstallResult, String> {
    let current_version = feed::resolve_current_version(&app.package_info().version.to_string());
    let client = shared_download_client()?;
    installer::download_and_install(
        &app,
        client,
        &current_version,
        download_url,
        asset_name,
        expected_size,
    )
    .await
}
