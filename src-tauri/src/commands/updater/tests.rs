use std::cmp::Ordering;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::feed::{
    build_check_result_for_channel, check_release_from_url_for_channel,
    fetch_latest_from_releases_list, parse_releases_list_response, pick_higher_candidate,
    select_windows_installer_asset, GitHubAsset, GitHubRelease, UpdateChannel,
};
use super::installer::{is_allowed_download_url, sanitize_asset_filename};
use super::semver::{compare_versions, is_newer_version, is_prerelease_version, SemVer};
use super::win_http::parse_progress_tokens;

fn sample_release(tag: &str, prerelease: bool, draft: bool) -> GitHubRelease {
    let ver = tag.trim_start_matches(['v', 'V']);
    GitHubRelease {
        tag_name: tag.to_string(),
        name: Some(format!("HappyTool {}", tag)),
        body: Some(format!("- Notes for {}", tag)),
        html_url: Some(format!(
            "https://github.com/sindng-ui/logextractor_rauri/releases/tag/{}",
            tag
        )),
        published_at: Some("2026-12-28T00:00:00Z".to_string()),
        draft: Some(draft),
        prerelease: Some(prerelease),
        assets: vec![GitHubAsset {
            name: format!("HappyTool Tauri_{}_x64-setup.exe", ver),
            browser_download_url: format!(
                "https://github.com/sindng-ui/logextractor_rauri/releases/download/{}/setup.exe",
                tag
            ),
            size: 12_345_678,
        }],
    }
}

async fn spawn_json_server(status: u16, body: String) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        if let Ok((mut stream, _)) = listener.accept().await {
            let mut req_buf = [0u8; 2048];
            let _ = stream.read(&mut req_buf).await;
            let header = format!(
                "HTTP/1.1 {} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                status,
                body.len()
            );
            let _ = stream.write_all(header.as_bytes()).await;
            let _ = stream.write_all(body.as_bytes()).await;
            let _ = stream.shutdown().await;
        }
    });
    format!("http://{}/feed.json", addr)
}

#[test]
fn parses_and_compares_semver_and_prerelease_variants() {
    assert!(is_newer_version("v2.2.6", "2.2.5"));
    assert!(is_newer_version("2.3.0", "v2.2.9"));
    assert!(is_newer_version("3.0.0", "2.99.99"));
    assert!(!is_newer_version("v2.2.5", "2.2.5"));
    assert!(!is_newer_version("v2.2.4", "2.2.5"));
    assert!(is_newer_version("v2.2.6", "v2.2.6-beta.1"));
    assert!(!is_newer_version("v2.2.6-beta.1", "v2.2.6"));
    assert!(is_newer_version("v2.2.6-beta.2", "v2.2.6-beta.1"));
    assert!(is_newer_version("v2.2.6-beta.10", "v2.2.6-beta.2"));
    assert!(!is_newer_version("invalid", "2.2.5"));
    assert!(SemVer::parse("beta-channel").is_none());
    assert!(SemVer::parse("2.2.6-").is_none());

    assert!(is_prerelease_version("2.2.6-beta.1"));
    assert!(is_prerelease_version("v2.2.6-beta.2"));
    assert!(!is_prerelease_version("2.2.6"));
    assert!(!is_prerelease_version("beta-channel"));
    assert_eq!(
        compare_versions("2.2.6-beta.2", "2.2.6"),
        Some(Ordering::Less)
    );
    assert_eq!(
        compare_versions("2.2.6", "2.2.6-beta.2"),
        Some(Ordering::Greater)
    );
}

#[test]
fn beta_channel_accepts_prerelease_while_stable_ignores_it() {
    let beta_rel = sample_release("v2.2.6-beta.1", true, false);
    let stable_res = build_check_result_for_channel(
        "2.2.5",
        beta_rel.clone(),
        UpdateChannel::Stable,
        None,
        false,
    );
    assert!(!stable_res.has_update);
    assert_eq!(stable_res.status, "up_to_date");
    assert!(stable_res.is_prerelease);

    let beta_res =
        build_check_result_for_channel("2.2.5", beta_rel, UpdateChannel::Beta, None, false);
    assert!(beta_res.has_update);
    assert_eq!(beta_res.status, "available");
    assert!(beta_res.is_prerelease);
    assert_eq!(beta_res.channel, "beta");
}

#[test]
fn pick_higher_candidate_upgrades_beta_to_promoted_stable() {
    let beta_candidate = build_check_result_for_channel(
        "2.2.6-beta.2",
        sample_release("v2.2.6-beta.2", true, false),
        UpdateChannel::Beta,
        None,
        false,
    );
    let stable_candidate = build_check_result_for_channel(
        "2.2.6-beta.2",
        sample_release("v2.2.6", false, false),
        UpdateChannel::Stable,
        None,
        false,
    );
    let chosen = pick_higher_candidate(Some(beta_candidate), Some(stable_candidate)).unwrap();
    assert_eq!(chosen.latest_version.as_deref(), Some("2.2.6"));
    assert!(!chosen.is_prerelease);
    assert!(chosen.has_update);
}

#[test]
fn pick_higher_candidate_selects_newer_beta_over_older_stable() {
    let beta_candidate = build_check_result_for_channel(
        "2.2.5",
        sample_release("v2.2.6-beta.1", true, false),
        UpdateChannel::Beta,
        None,
        false,
    );
    let stable_candidate = build_check_result_for_channel(
        "2.2.5",
        sample_release("v2.2.5", false, false),
        UpdateChannel::Stable,
        None,
        false,
    );
    let chosen = pick_higher_candidate(Some(beta_candidate), Some(stable_candidate)).unwrap();
    assert_eq!(chosen.latest_version.as_deref(), Some("2.2.6-beta.1"));
    assert!(chosen.is_prerelease);
    assert!(chosen.has_update);
}

#[test]
fn releases_list_filters_out_non_semver_beta_channel_pointer_and_drafts() {
    let payload = r#"[
      { "tag_name": "beta-channel", "draft": false, "prerelease": true, "assets": [] },
      { "tag_name": "v2.2.7-beta.1", "draft": true, "prerelease": true, "assets": [] },
      { "tag_name": "v2.2.6-beta.2", "draft": false, "prerelease": true, "assets": [] },
      { "tag_name": "v2.2.5", "draft": false, "prerelease": false, "assets": [] }
    ]"#;

    let beta_res =
        parse_releases_list_response(200, payload, None, "2.2.5", UpdateChannel::Beta, false)
            .unwrap();
    assert_eq!(beta_res.latest_version.as_deref(), Some("2.2.6-beta.2"));
    assert!(beta_res.has_update);
    assert!(beta_res.is_prerelease);

    let stable_res =
        parse_releases_list_response(200, payload, None, "2.2.5", UpdateChannel::Stable, false)
            .unwrap();
    assert_eq!(stable_res.latest_version.as_deref(), Some("2.2.5"));
    assert!(!stable_res.has_update);
    assert!(!stable_res.is_prerelease);
}

#[test]
fn selects_nsis_setup_exe_before_generic_exe_and_msi() {
    let assets = vec![
        GitHubAsset {
            name: "HappyTool Tauri_2.2.6_x64_en-US.msi".to_string(),
            browser_download_url:
                "https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.6/app.msi"
                    .to_string(),
            size: 100,
        },
        GitHubAsset {
            name: "HappyTool Tauri_2.2.6_x64-setup.exe".to_string(),
            browser_download_url:
                "https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.6/setup.exe"
                    .to_string(),
            size: 200,
        },
    ];

    let selected = select_windows_installer_asset(&assets).unwrap();
    assert_eq!(selected.name, "HappyTool Tauri_2.2.6_x64-setup.exe");
}

#[test]
fn rejects_untrusted_urls_and_sanitizes_filenames() {
    assert!(!is_allowed_download_url("http://evil.example.com/setup.exe"));
    assert!(!is_allowed_download_url("http://github.com/test"));
    assert!(is_allowed_download_url(
        "https://objects.githubusercontent.com/abc"
    ));
    assert_eq!(
        sanitize_asset_filename("../../bad/path/HappyTool_2.2.6-beta.1-setup.exe"),
        "HappyTool_2.2.6-beta.1-setup.exe"
    );
    assert_eq!(
        parse_progress_tokens("500 1000"),
        Some((500, Some(1000), Some(50)))
    );
    assert_eq!(parse_progress_tokens("1024 -1"), Some((1024, None, None)));
}

#[tokio::test]
async fn mock_http_reads_beta_manifest_and_releases_list() {
    let client = reqwest::Client::new();
    let beta_json = r#"{
      "tag_name": "v2.2.6-beta.1",
      "name": "HappyTool v2.2.6-beta.1 (Beta)",
      "body": "- Beta feature",
      "html_url": "https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.2.6-beta.1",
      "draft": false,
      "prerelease": true,
      "assets": [
        {
          "name": "HappyTool Tauri_2.2.6-beta.1_x64-setup.exe",
          "browser_download_url": "https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.6-beta.1/setup.exe",
          "size": 1024
        }
      ]
    }"#;
    let url = spawn_json_server(200, beta_json.to_string()).await;
    let res = check_release_from_url_for_channel(
        &client,
        &url,
        "2.2.5",
        UpdateChannel::Beta,
        None,
        true,
    )
    .await
    .unwrap();
    assert!(res.has_update);
    assert!(res.is_prerelease);
    assert_eq!(res.latest_version.as_deref(), Some("2.2.6-beta.1"));

    let list_json = r#"[
      { "tag_name": "beta-channel", "draft": false, "prerelease": true, "assets": [] },
      { "tag_name": "v2.2.6-beta.3", "draft": false, "prerelease": true, "assets": [] }
    ]"#;
    let list_url = spawn_json_server(200, list_json.to_string()).await;
    let list_res =
        fetch_latest_from_releases_list(&client, &list_url, "2.2.6-beta.1", UpdateChannel::Beta, true)
            .await
            .unwrap();
    assert!(list_res.has_update);
    assert_eq!(list_res.latest_version.as_deref(), Some("2.2.6-beta.3"));
}
