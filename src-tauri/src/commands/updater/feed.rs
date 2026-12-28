use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

use super::installer::is_allowed_download_url;
use super::semver::{
    compare_versions, is_newer_version, is_prerelease_version, normalize_version, SemVer,
};
use super::win_http::format_reqwest_error;

pub const GITHUB_LATEST_MANIFEST_URL: &str =
    "https://github.com/sindng-ui/logextractor_rauri/releases/latest/download/latest.json";
pub const GITHUB_BETA_MANIFEST_URL: &str =
    "https://github.com/sindng-ui/logextractor_rauri/releases/download/beta-channel/beta.json";
pub const GITHUB_LATEST_API_URL: &str =
    "https://api.github.com/repos/sindng-ui/logextractor_rauri/releases/latest";
pub const GITHUB_RELEASES_LIST_URL: &str =
    "https://api.github.com/repos/sindng-ui/logextractor_rauri/releases?per_page=10";
pub const GITHUB_RELEASES_PAGE_URL: &str =
    "https://github.com/sindng-ui/logextractor_rauri/releases";

pub const ENV_UPDATE_FEED_URL: &str = "HAPPYTOOL_UPDATE_FEED_URL";
pub const ENV_UPDATE_BETA_FEED_URL: &str = "HAPPYTOOL_UPDATE_BETA_FEED_URL";
pub const ENV_CURRENT_VERSION_OVERRIDE: &str = "HAPPYTOOL_CURRENT_VERSION_OVERRIDE";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdateChannel {
    Stable,
    Beta,
}

impl UpdateChannel {
    pub fn parse_lossy(raw: Option<&str>) -> Self {
        match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            Some("beta") => Self::Beta,
            _ => Self::Stable,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Stable => "stable",
            Self::Beta => "beta",
        }
    }
}

#[derive(Debug, Deserialize, Clone)]
pub struct GitHubAsset {
    pub name: String,
    pub browser_download_url: String,
    #[serde(default)]
    pub size: u64,
}

#[derive(Debug, Deserialize, Clone)]
pub struct GitHubRelease {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub html_url: Option<String>,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub draft: Option<bool>,
    #[serde(default)]
    pub prerelease: Option<bool>,
    #[serde(default)]
    pub assets: Vec<GitHubAsset>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub status: String, // "available" | "up_to_date" | "not_modified"
    pub has_update: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_name: Option<String>,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
    pub html_url: Option<String>,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub etag: Option<String>,
    pub is_dev_mode: bool,
    pub is_prerelease: bool,
    pub channel: String,
    pub is_rollback: bool,
}

pub fn resolve_custom_feed_url() -> Option<String> {
    std::env::var(ENV_UPDATE_FEED_URL)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn resolve_custom_beta_feed_url() -> Option<String> {
    std::env::var(ENV_UPDATE_BETA_FEED_URL)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn resolve_current_version(app_version: &str) -> String {
    let raw = std::env::var(ENV_CURRENT_VERSION_OVERRIDE)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| app_version.to_string());
    normalize_version(&raw)
}

pub fn select_windows_installer_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    let valid_assets: Vec<&GitHubAsset> = assets
        .iter()
        .filter(|a| {
            let lower = a.name.to_ascii_lowercase();
            !lower.ends_with(".sig")
                && !lower.ends_with(".sha256")
                && is_allowed_download_url(&a.browser_download_url)
        })
        .collect();

    // 1. Prefer NSIS setup .exe (e.g., HappyTool Tauri_2.2.6-beta.1_x64-setup.exe)
    if let Some(asset) = valid_assets.iter().copied().find(|a| {
        let lower = a.name.to_ascii_lowercase();
        lower.ends_with(".exe") && lower.contains("setup")
    }) {
        return Some(asset);
    }

    // 2. Fallback to any Windows .exe
    if let Some(asset) = valid_assets
        .iter()
        .copied()
        .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
    {
        return Some(asset);
    }

    // 3. Fallback to Windows .msi
    valid_assets
        .iter()
        .copied()
        .find(|a| a.name.to_ascii_lowercase().ends_with(".msi"))
}

pub fn build_empty_result(
    status: &str,
    current_version: &str,
    channel: UpdateChannel,
    etag: Option<String>,
    is_dev_mode: bool,
) -> UpdateCheckResult {
    UpdateCheckResult {
        status: status.to_string(),
        has_update: false,
        current_version: normalize_version(current_version),
        latest_version: None,
        release_name: None,
        release_notes: None,
        published_at: None,
        html_url: None,
        download_url: None,
        asset_name: None,
        asset_size: None,
        etag,
        is_dev_mode,
        is_prerelease: false,
        channel: channel.as_str().to_string(),
        is_rollback: false,
    }
}

pub fn build_check_result_for_channel(
    current_version: &str,
    release: GitHubRelease,
    channel: UpdateChannel,
    etag: Option<String>,
    is_dev_mode: bool,
) -> UpdateCheckResult {
    let current_norm = normalize_version(current_version);
    let latest_clean = normalize_version(&release.tag_name);
    let is_draft = release.draft.unwrap_or(false);
    let is_prerelease = release.prerelease.unwrap_or(false) || is_prerelease_version(&latest_clean);
    let eligible = match channel {
        UpdateChannel::Beta => !is_draft,
        UpdateChannel::Stable => !is_draft && !is_prerelease,
    };
    let has_update = eligible && is_newer_version(&release.tag_name, &current_norm);
    let selected_asset = select_windows_installer_asset(&release.assets);

    UpdateCheckResult {
        status: if has_update {
            "available".to_string()
        } else {
            "up_to_date".to_string()
        },
        has_update,
        current_version: current_norm,
        latest_version: if latest_clean.is_empty() {
            None
        } else {
            Some(latest_clean)
        },
        release_name: release.name,
        release_notes: release.body,
        published_at: release.published_at,
        html_url: release
            .html_url
            .filter(|s| !s.trim().is_empty())
            .or_else(|| Some(GITHUB_RELEASES_PAGE_URL.to_string())),
        download_url: selected_asset.map(|a| a.browser_download_url.clone()),
        asset_name: selected_asset.map(|a| a.name.clone()),
        asset_size: selected_asset.and_then(|a| if a.size > 0 { Some(a.size) } else { None }),
        etag,
        is_dev_mode,
        is_prerelease,
        channel: channel.as_str().to_string(),
        is_rollback: false,
    }
}

/// Choose the higher SemVer candidate between a Beta feed result and a Stable feed result.
/// When versions are equal, prefer the non-prerelease (Stable) candidate.
pub fn pick_higher_candidate(
    beta: Option<UpdateCheckResult>,
    stable: Option<UpdateCheckResult>,
) -> Option<UpdateCheckResult> {
    match (beta, stable) {
        (Some(b), Some(s)) => {
            let b_ver = b.latest_version.as_deref().unwrap_or("");
            let s_ver = s.latest_version.as_deref().unwrap_or("");
            match compare_versions(b_ver, s_ver) {
                Some(Ordering::Greater) => Some(b),
                Some(Ordering::Less) => Some(s),
                Some(Ordering::Equal) => {
                    if !s.is_prerelease {
                        Some(s)
                    } else {
                        Some(b)
                    }
                }
                None => {
                    if b.has_update && !s.has_update {
                        Some(b)
                    } else {
                        Some(s)
                    }
                }
            }
        }
        (Some(b), None) => Some(b),
        (None, Some(s)) => Some(s),
        (None, None) => None,
    }
}

fn format_http_status_error(status: u16, body: &str, ratelimit_remaining: Option<&str>) -> String {
    if (status == 403 || status == 429)
        && (ratelimit_remaining == Some("0")
            || body.to_ascii_lowercase().contains("rate limit"))
    {
        return "GitHub API rate limit exceeded. Please try again later.".to_string();
    }
    if status == 403 {
        return "Access denied by server or corporate proxy (HTTP 403).".to_string();
    }
    format!("GitHub release server returned HTTP {}", status)
}

async fn fetch_url_text(
    client: &reqwest::Client,
    url: &str,
    current_version: &str,
    etag: Option<&str>,
) -> Result<(u16, String, Option<String>, Option<String>), String> {
    let ua = format!("HappyTool-Tauri/{}", normalize_version(current_version));
    let is_github_api = url
        .trim()
        .to_ascii_lowercase()
        .starts_with("https://api.github.com/");
    let accept = if is_github_api {
        "application/vnd.github+json"
    } else {
        "application/json"
    };

    let mut req = client
        .get(url)
        .header(reqwest::header::USER_AGENT, &ua)
        .header(reqwest::header::ACCEPT, accept);

    if is_github_api {
        req = req.header("X-GitHub-Api-Version", "2022-11-28");
    }

    if let Some(tag) = etag.filter(|s| !s.trim().is_empty()) {
        req = req.header("If-None-Match", tag);
    }

    match req.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let resp_etag = resp
                .headers()
                .get("etag")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            let remaining = resp
                .headers()
                .get("x-ratelimit-remaining")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            let body = if status == 304 {
                String::new()
            } else {
                resp.text().await.map_err(|e| {
                    format!("Failed to read release response: {}", format_reqwest_error(&e))
                })?
            };
            Ok((status, body, resp_etag, remaining))
        }
        Err(primary_err) => {
            let primary_msg = format_reqwest_error(&primary_err);

            #[cfg(windows)]
            if url.trim().starts_with("https://") {
                match super::win_http::fetch_text_via_windows_proxy(url, &ua, accept, etag, 12)
                    .await
                {
                    Ok(win_resp) => {
                        return Ok((win_resp.status, win_resp.body, win_resp.etag, None));
                    }
                    Err(fallback_err) => {
                        return Err(format!(
                            "Network error while checking updates: {} (Windows proxy fallback failed: {})",
                            primary_msg, fallback_err
                        ));
                    }
                }
            }

            Err(format!(
                "Network error while checking updates: {}",
                primary_msg
            ))
        }
    }
}

pub fn parse_single_release_response(
    status: u16,
    body: &str,
    resp_etag: Option<String>,
    remaining: Option<&str>,
    req_etag: Option<&str>,
    current_version: &str,
    channel: UpdateChannel,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    if status == 304 {
        return Ok(build_empty_result(
            "not_modified",
            current_version,
            channel,
            req_etag.map(|s| s.to_string()),
            is_dev_mode,
        ));
    }
    if !(200..300).contains(&status) {
        return Err(format_http_status_error(status, body, remaining));
    }

    let release: GitHubRelease = serde_json::from_str(body)
        .map_err(|e| format!("Failed to parse GitHub release JSON: {}", e))?;

    if release.draft.unwrap_or(false) {
        return Ok(build_empty_result(
            "up_to_date",
            current_version,
            channel,
            resp_etag,
            is_dev_mode,
        ));
    }

    Ok(build_check_result_for_channel(
        current_version,
        release,
        channel,
        resp_etag,
        is_dev_mode,
    ))
}

pub fn parse_releases_list_response(
    status: u16,
    body: &str,
    remaining: Option<&str>,
    current_version: &str,
    channel: UpdateChannel,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    if status == 404 {
        return Ok(build_empty_result(
            "up_to_date",
            current_version,
            channel,
            None,
            is_dev_mode,
        ));
    }
    if !(200..300).contains(&status) {
        return Err(format_http_status_error(status, body, remaining));
    }

    let releases: Vec<GitHubRelease> = serde_json::from_str(body)
        .map_err(|e| format!("Failed to parse GitHub releases list JSON: {}", e))?;

    let best = releases
        .into_iter()
        .filter(|r| {
            if r.draft.unwrap_or(false) {
                return false;
            }
            // Ignore non-SemVer pointer releases such as `beta-channel`
            if SemVer::parse(&r.tag_name).is_none() {
                return false;
            }
            if channel == UpdateChannel::Stable {
                let norm = normalize_version(&r.tag_name);
                return !r.prerelease.unwrap_or(false) && !is_prerelease_version(&norm);
            }
            true
        })
        .max_by(|a, b| compare_versions(&a.tag_name, &b.tag_name).unwrap_or(Ordering::Equal));

    let Some(release) = best else {
        return Ok(build_empty_result(
            "up_to_date",
            current_version,
            channel,
            None,
            is_dev_mode,
        ));
    };

    Ok(build_check_result_for_channel(
        current_version,
        release,
        channel,
        None,
        is_dev_mode,
    ))
}

pub async fn check_release_from_url_for_channel(
    client: &reqwest::Client,
    url: &str,
    current_version: &str,
    channel: UpdateChannel,
    etag: Option<&str>,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    let (status, body, resp_etag, remaining) =
        fetch_url_text(client, url, current_version, etag).await?;
    parse_single_release_response(
        status,
        &body,
        resp_etag,
        remaining.as_deref(),
        etag,
        current_version,
        channel,
        is_dev_mode,
    )
}

pub async fn fetch_latest_from_releases_list(
    client: &reqwest::Client,
    list_url: &str,
    current_version: &str,
    channel: UpdateChannel,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    let (status, body, _etag, remaining) =
        fetch_url_text(client, list_url, current_version, None).await?;
    parse_releases_list_response(
        status,
        &body,
        remaining.as_deref(),
        current_version,
        channel,
        is_dev_mode,
    )
}

enum ManifestFetchOutcome {
    Found(UpdateCheckResult),
    NotFound,
    Failed(String),
}

async fn fetch_manifest_for_channel(
    client: &reqwest::Client,
    url: &str,
    current_version: &str,
    channel: UpdateChannel,
    etag: Option<&str>,
    is_dev_mode: bool,
) -> ManifestFetchOutcome {
    match fetch_url_text(client, url, current_version, etag).await {
        Err(err) => ManifestFetchOutcome::Failed(err),
        Ok((status, body, resp_etag, remaining)) => {
            if status == 404 {
                return ManifestFetchOutcome::NotFound;
            }
            match parse_single_release_response(
                status,
                &body,
                resp_etag,
                remaining.as_deref(),
                etag,
                current_version,
                channel,
                is_dev_mode,
            ) {
                Ok(res) => ManifestFetchOutcome::Found(res),
                Err(err) => ManifestFetchOutcome::Failed(err),
            }
        }
    }
}

pub(crate) async fn check_stable_cascade_with_urls(
    client: &reqwest::Client,
    manifest_url: &str,
    api_url: &str,
    list_url: &str,
    current_version: &str,
    etag: Option<&str>,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    // 1. Rate-limit-free GitHub Releases CDN manifest (`latest.json`)
    match fetch_manifest_for_channel(
        client,
        manifest_url,
        current_version,
        UpdateChannel::Stable,
        etag,
        is_dev_mode,
    )
    .await
    {
        ManifestFetchOutcome::Found(res) => return Ok(res),
        ManifestFetchOutcome::Failed(err) => return Err(err),
        ManifestFetchOutcome::NotFound => {}
    }

    // 2. Fallback to GitHub REST API `/releases/latest` ONLY when manifest returns HTTP 404
    // (supports legacy releases published before `latest.json` existed)
    let (status, body, resp_etag, remaining) =
        fetch_url_text(client, api_url, current_version, None).await?;

    if status == 404 {
        return fetch_latest_from_releases_list(
            client,
            list_url,
            current_version,
            UpdateChannel::Stable,
            is_dev_mode,
        )
        .await;
    }

    parse_single_release_response(
        status,
        &body,
        resp_etag,
        remaining.as_deref(),
        None,
        current_version,
        UpdateChannel::Stable,
        is_dev_mode,
    )
}

async fn check_stable_cascade(
    client: &reqwest::Client,
    current_version: &str,
    etag: Option<&str>,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    if let Some(custom_url) = resolve_custom_feed_url() {
        return check_release_from_url_for_channel(
            client,
            &custom_url,
            current_version,
            UpdateChannel::Stable,
            etag,
            is_dev_mode,
        )
        .await;
    }

    check_stable_cascade_with_urls(
        client,
        GITHUB_LATEST_MANIFEST_URL,
        GITHUB_LATEST_API_URL,
        GITHUB_RELEASES_LIST_URL,
        current_version,
        etag,
        is_dev_mode,
    )
    .await
}

pub(crate) async fn check_beta_cascade_with_urls(
    client: &reqwest::Client,
    beta_manifest_url: &str,
    list_url: &str,
    current_version: &str,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    // 1. Rate-limit-free rolling Beta manifest (`beta-channel/beta.json`)
    match fetch_manifest_for_channel(
        client,
        beta_manifest_url,
        current_version,
        UpdateChannel::Beta,
        None,
        is_dev_mode,
    )
    .await
    {
        ManifestFetchOutcome::Found(res) => return Ok(res),
        ManifestFetchOutcome::Failed(err) => return Err(err),
        ManifestFetchOutcome::NotFound => {}
    }

    // 2. Fallback to `/releases?per_page=10` ONLY when `beta.json` returns HTTP 404
    fetch_latest_from_releases_list(
        client,
        list_url,
        current_version,
        UpdateChannel::Beta,
        is_dev_mode,
    )
    .await
}

async fn check_beta_cascade(
    client: &reqwest::Client,
    current_version: &str,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    check_beta_cascade_with_urls(
        client,
        GITHUB_BETA_MANIFEST_URL,
        GITHUB_RELEASES_LIST_URL,
        current_version,
        is_dev_mode,
    )
    .await
}

/// Check latest release using a rate-limit-free cascade:
/// - Stable: `latest.json` CDN -> `api.github.com/.../releases/latest` -> `/releases?per_page=10` (stable only)
/// - Beta: concurrently queries `beta-channel/beta.json` (fallback `/releases?per_page=10`) and Stable
///   via `tokio::join!`, selecting the higher SemVer so Beta users auto-upgrade when Stable is promoted.
pub async fn check_latest_release(
    client: &reqwest::Client,
    current_version: &str,
    channel: UpdateChannel,
    etag: Option<&str>,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    if channel == UpdateChannel::Stable {
        return check_stable_cascade(client, current_version, etag, is_dev_mode).await;
    }

    match (resolve_custom_beta_feed_url(), resolve_custom_feed_url()) {
        (Some(beta_url), Some(stable_url)) => {
            let (beta_res, stable_res) = tokio::join!(
                check_release_from_url_for_channel(
                    client,
                    &beta_url,
                    current_version,
                    UpdateChannel::Beta,
                    None,
                    is_dev_mode,
                ),
                check_release_from_url_for_channel(
                    client,
                    &stable_url,
                    current_version,
                    UpdateChannel::Stable,
                    None,
                    is_dev_mode,
                )
            );
            let err = beta_res
                .as_ref()
                .err()
                .cloned()
                .or_else(|| stable_res.as_ref().err().cloned())
                .unwrap_or_else(|| "Failed to check custom beta/stable feeds.".into());
            let mut chosen = pick_higher_candidate(beta_res.ok(), stable_res.ok()).ok_or(err)?;
            chosen.channel = UpdateChannel::Beta.as_str().to_string();
            chosen.etag = None;
            return Ok(chosen);
        }
        (Some(beta_url), None) => {
            return check_release_from_url_for_channel(
                client,
                &beta_url,
                current_version,
                UpdateChannel::Beta,
                None,
                is_dev_mode,
            )
            .await;
        }
        (None, Some(custom_url)) => {
            return check_release_from_url_for_channel(
                client,
                &custom_url,
                current_version,
                UpdateChannel::Beta,
                None,
                is_dev_mode,
            )
            .await;
        }
        (None, None) => {}
    }

    let (beta_res, stable_res) = tokio::join!(
        check_beta_cascade(client, current_version, is_dev_mode),
        check_stable_cascade(client, current_version, None, is_dev_mode)
    );

    let fallback_err = stable_res
        .as_ref()
        .err()
        .cloned()
        .or_else(|| beta_res.as_ref().err().cloned())
        .unwrap_or_else(|| "Failed to check beta/stable releases.".into());

    let mut chosen =
        pick_higher_candidate(beta_res.ok(), stable_res.ok()).ok_or(fallback_err)?;
    chosen.channel = UpdateChannel::Beta.as_str().to_string();
    chosen.etag = None;
    Ok(chosen)
}

/// Fetch the latest Stable release for explicit downgrade/rollback when running a prerelease build.
pub async fn check_stable_rollback_release(
    client: &reqwest::Client,
    current_version: &str,
    is_dev_mode: bool,
) -> Result<UpdateCheckResult, String> {
    let mut res = check_stable_cascade(client, current_version, None, is_dev_mode).await?;
    res.is_rollback = true;
    res.is_prerelease = false;
    res.channel = UpdateChannel::Stable.as_str().to_string();
    res.etag = None;
    let can_rollback = is_prerelease_version(&res.current_version)
        && res
            .latest_version
            .as_deref()
            .map(|v| !v.is_empty() && v != res.current_version)
            .unwrap_or(false);
    res.has_update = can_rollback;
    res.status = if can_rollback {
        "available".to_string()
    } else {
        "up_to_date".to_string()
    };
    Ok(res)
}
