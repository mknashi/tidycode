//! Dedicated, bounded LLM transport. TLS is verified; redirects, cookies and retries are disabled.
use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{ipc::Channel, State};
use tokio::sync::watch;
const SERVICE: &str = "llm.tidycode";
const LIMIT: usize = 4 * 1024 * 1024;
struct Run {
    cancel: watch::Sender<bool>,
    ack: watch::Sender<u64>,
}
#[derive(Default)]
pub struct LlmState {
    active: Mutex<HashMap<String, Run>>,
    cancelled: Mutex<HashMap<String, Instant>>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    request_id: String,
    base_url: String,
    allow_http: bool,
    credential_id: Option<String>,
    operation: String,
    body: Option<String>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Chunk {
    sequence: u64,
    bytes: Vec<u8>,
}
#[derive(Serialize, Deserialize)]
struct Credential {
    base_url: String,
    key: String,
}
fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if [8, 13, 18, 23].contains(&i) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
fn base_url(value: &str, allow_http: bool) -> Result<Url, String> {
    if value.len() > 2048 {
        return Err("Connection URL exceeds 2,048 characters.".into());
    }
    let url = Url::parse(value).map_err(|_| "Invalid connection URL.")?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "Use HTTP(S) without credentials, query parameters or fragments in the URL.".into(),
        );
    }
    let local = matches!(
        url.host_str(),
        Some("localhost" | "127.0.0.1" | "[::1]" | "::1")
    );
    if url.scheme() == "http" && !local && !allow_http {
        return Err("Remote HTTP requires explicit approval for this connection.".into());
    }
    Ok(url)
}
fn entry(id: &str) -> Result<keyring::Entry, String> {
    if !valid_id(id) {
        return Err("Invalid AI credential identifier.".into());
    }
    keyring::Entry::new(SERVICE, id).map_err(|_| "OS credential storage is unavailable.".into())
}
#[tauri::command]
pub async fn llm_credential_set(
    id: String,
    base_url: String,
    allow_http: bool,
    value: String,
) -> Result<(), String> {
    let url = self::base_url(&base_url, allow_http)?.to_string();
    if value.is_empty() || value.len() > 16384 || value.bytes().any(|b| b <= 32 || b >= 127) {
        return Err("Invalid AI API key.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let serialized = serde_json::to_string(&Credential {
            base_url: url.trim_end_matches('/').into(),
            key: value,
        })
        .map_err(|_| "Could not prepare credential.")?;
        entry(&id)?
            .set_password(&serialized)
            .map_err(|_| "Could not save the AI credential. No plaintext fallback was used.".into())
    })
    .await
    .map_err(|_| "OS credential operation failed.".to_owned())?
}
#[tauri::command]
pub async fn llm_credential_delete(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || match entry(&id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("Could not remove the AI credential.".into()),
    })
    .await
    .map_err(|_| "OS credential operation failed.".to_owned())?
}
async fn key(id: String, base: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let raw = entry(&id)?
            .get_password()
            .map_err(|_| "AI credential is unavailable. Re-enter it in Models & connections.")?;
        let credential: Credential =
            serde_json::from_str(&raw).map_err(|_| "AI credential is invalid.")?;
        if credential.base_url != base {
            return Err(
                "The endpoint changed. Re-enter the credential for this destination.".into(),
            );
        }
        Ok(credential.key)
    })
    .await
    .map_err(|_| "OS credential operation failed.".to_owned())?
}
#[tauri::command]
pub fn llm_stream_cancel(state: State<'_, LlmState>, request_id: String) -> Result<(), String> {
    if !valid_id(&request_id) {
        return Err("Invalid request identifier.".into());
    }
    let active = state
        .active
        .lock()
        .map_err(|_| "Transport state unavailable.")?;
    if let Some(run) = active.get(&request_id) {
        let _ = run.cancel.send(true);
    } else {
        let mut cancelled = state
            .cancelled
            .lock()
            .map_err(|_| "Transport state unavailable.")?;
        cancelled.retain(|_, at| at.elapsed() < Duration::from_secs(120));
        if cancelled.len() < 64 {
            cancelled.insert(request_id, Instant::now());
        }
    }
    Ok(())
}
#[tauri::command]
pub fn llm_stream_ack(
    state: State<'_, LlmState>,
    request_id: String,
    sequence: u64,
) -> Result<(), String> {
    if !valid_id(&request_id) {
        return Err("Invalid request identifier.".into());
    }
    if let Some(run) = state
        .active
        .lock()
        .map_err(|_| "Transport state unavailable.")?
        .get(&request_id)
    {
        let _ = run.ack.send(sequence);
    }
    Ok(())
}
async fn execute(
    request: &Request,
    channel: Channel<Chunk>,
    mut ack: watch::Receiver<u64>,
) -> Result<(), String> {
    let url = base_url(&request.base_url, request.allow_http)?;
    let path = match request.operation.as_str() {
        "chat" => "chat/completions",
        "models" => "models",
        _ => return Err("Unsupported model operation.".into()),
    };
    if request
        .body
        .as_ref()
        .is_some_and(|body| body.len() > 1024 * 1024)
    {
        return Err("Model request exceeds 1 MiB.".into());
    }
    if request.operation == "chat" {
        let body: serde_json::Value = serde_json::from_str(request.body.as_deref().unwrap_or(""))
            .map_err(|_| "Invalid model request JSON.")?;
        if body.get("model").and_then(|v| v.as_str()).is_none()
            || body.get("messages").and_then(|v| v.as_array()).is_none()
        {
            return Err("A model and messages are required.".into());
        }
    }
    let client = Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .no_proxy()
        .build()
        .map_err(|_| "Could not initialize verified TLS transport.")?;
    let target = format!("{}/{}", url.as_str().trim_end_matches('/'), path);
    let mut builder = if request.operation == "models" {
        client.get(target)
    } else {
        client
            .post(target)
            .header("Content-Type", "application/json")
            .body(request.body.clone().unwrap_or_default())
    };
    if let Some(id) = &request.credential_id {
        builder =
            builder.bearer_auth(key(id.clone(), url.as_str().trim_end_matches('/').into()).await?);
    }
    let mut response = builder.send().await.map_err(|_| {
        "Native model request failed. Check the endpoint, network and TLS. It was not retried."
    })?;
    if !response.status().is_success() {
        return Err(format!("Provider returned HTTP {}. Check authentication, model access, compatibility and quotas. No retry was used.", response.status().as_u16()));
    }
    let streaming = request
        .body
        .as_ref()
        .and_then(|body| serde_json::from_str::<serde_json::Value>(body).ok())
        .and_then(|body| body.get("stream").and_then(|v| v.as_bool()))
        .unwrap_or(false);
    if streaming
        && !response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase()
            .contains("text/event-stream")
    {
        return Err(
            "Streaming requires text/event-stream. Disable streaming for JSON-only endpoints."
                .into(),
        );
    }
    let mut size = 0;
    let mut sequence = 0;
    loop {
        let chunk = tokio::time::timeout(Duration::from_secs(20), response.chunk())
            .await
            .map_err(|_| "The model stream stalled. It was not retried.")?
            .map_err(|_| "The model stream disconnected. It was not retried.")?;
        let Some(chunk) = chunk else {
            break;
        };
        size += chunk.len();
        if size > LIMIT {
            return Err("Provider response exceeds 4 MiB.".into());
        }
        for bytes in chunk.chunks(16 * 1024) {
            sequence += 1;
            channel
                .send(Chunk {
                    sequence,
                    bytes: bytes.to_vec(),
                })
                .map_err(|_| "The model response consumer disconnected.")?;
            // At most one 16 KiB IPC chunk is in flight. Cancellation drops this future.
            tokio::time::timeout(Duration::from_secs(20), async {
                while *ack.borrow_and_update() < sequence {
                    ack.changed()
                        .await
                        .map_err(|_| "The model consumer disconnected.")?;
                }
                Ok::<(), &str>(())
            })
            .await
            .map_err(|_| "The model response consumer timed out.")?
            .map_err(str::to_owned)?;
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn llm_stream_request(
    state: State<'_, LlmState>,
    request: Request,
    channel: Channel<Chunk>,
) -> Result<(), String> {
    if !valid_id(&request.request_id) {
        return Err("Invalid model request identifier.".into());
    }
    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    let (ack_tx, ack_rx) = watch::channel(0);
    {
        let mut active = state
            .active
            .lock()
            .map_err(|_| "Transport state unavailable.")?;
        {
            let mut cancelled = state
                .cancelled
                .lock()
                .map_err(|_| "Transport state unavailable.")?;
            cancelled.retain(|_, at| at.elapsed() < Duration::from_secs(120));
            if cancelled.remove(&request.request_id).is_some() {
                return Err("Model request cancelled.".into());
            }
            if cancelled.len() >= 64 {
                return Err(
                    "Too many recent cancellations. Wait before starting another model request."
                        .into(),
                );
            }
        }
        if active.len() >= 4 || active.contains_key(&request.request_id) {
            return Err("Too many active model requests or a duplicate request identifier.".into());
        }
        active.insert(
            request.request_id.clone(),
            Run {
                cancel: cancel_tx,
                ack: ack_tx,
            },
        );
    }
    let result = tokio::select! {
        result = tokio::time::timeout(Duration::from_secs(120), execute(&request, channel, ack_rx)) => result.unwrap_or_else(|_| Err("The model request timed out. It was not retried.".into())),
        _ = cancel_rx.changed() => Err("Model request cancelled.".into()),
    };
    state
        .active
        .lock()
        .map_err(|_| "Transport state unavailable.")?
        .remove(&request.request_id);
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn destinations_and_ids_are_constrained() {
        assert!(base_url("http://localhost:11434/v1", false).is_ok());
        assert!(base_url("http://127.0.0.1/v1", false).is_ok());
        assert!(base_url("http://remote.test/v1", false).is_err());
        assert!(base_url("http://remote.test/v1", true).is_ok());
        for url in [
            "file:///tmp/a",
            "https://user:key@host/v1",
            "https://host/v1?key=x",
            "https://host/v1#x",
        ] {
            assert!(base_url(url, false).is_err());
        }
        assert!(valid_id("00000000-0000-4000-8000-000000000001"));
        assert!(!valid_id("groqApiKey"));
    }
    async fn server(
        status: &str,
        content_type: &str,
        body: &str,
        extra: &str,
    ) -> (String, tokio::task::JoinHandle<String>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let response = format!("HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n{extra}\r\n{body}", body.len());
        let task = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buffer = vec![0; 8192];
            let size = socket.read(&mut buffer).await.unwrap();
            socket.write_all(response.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&buffer[..size]).to_string()
        });
        (format!("http://{address}/v1"), task)
    }
    fn request(base: String) -> Request {
        Request { request_id: "00000000-0000-4000-8000-000000000001".into(), base_url: base, allow_http: false, credential_id: None, operation: "chat".into(), body: Some(r#"{"model":"fixture","messages":[{"role":"user","content":"test"}],"stream":true}"#.into()) }
    }
    #[tokio::test]
    async fn native_stream_preserves_bytes_and_sends_only_to_reviewed_path() {
        let body =
            "data: {\"choices\":[{\"delta\":{\"content\":\"Hello 🌍\"}}]}\n\ndata: [DONE]\n\n";
        let (base, task) = server("200 OK", "text/event-stream", body, "").await;
        let output = std::sync::Arc::new(Mutex::new(Vec::new()));
        let received = output.clone();
        let (tx, rx) = watch::channel(0);
        let channel = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(text) = body {
                let value: serde_json::Value = serde_json::from_str(&text).unwrap();
                received.lock().unwrap().extend(
                    value["bytes"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(|v| v.as_u64().unwrap() as u8),
                );
                let _ = tx.send(value["sequence"].as_u64().unwrap());
            }
            Ok(())
        });
        execute(&request(base), channel, rx).await.unwrap();
        assert_eq!(
            String::from_utf8(output.lock().unwrap().clone()).unwrap(),
            body
        );
        let sent = task.await.unwrap();
        assert!(sent.starts_with("POST /v1/chat/completions "));
        assert!(!sent.to_lowercase().contains("cookie:"));
    }
    #[tokio::test]
    async fn redirects_and_http_errors_are_not_replayed_or_disclosed() {
        for status in ["302 Found", "401 Unauthorized"] {
            let (base, task) = server(
                status,
                "text/plain",
                "sensitive-server-error",
                "Location: http://127.0.0.1:1/secret\r\n",
            )
            .await;
            let (_, rx) = watch::channel(0);
            let error = execute(&request(base), Channel::new(|_| Ok(())), rx)
                .await
                .unwrap_err();
            assert!(error.contains(&status[..3]));
            assert!(!error.contains("sensitive-server-error"));
            assert!(!error.contains("/secret"));
            task.await.unwrap();
        }
    }
    #[tokio::test]
    async fn native_ipc_is_bounded_until_consumer_acknowledges() {
        let (base, task) = server("200 OK", "text/event-stream", &"x".repeat(65536), "").await;
        let count = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let received = count.clone();
        let (tx, rx) = watch::channel(0);
        let channel = Channel::new(move |_| {
            received.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Ok(())
        });
        let pending = tokio::spawn(async move { execute(&request(base), channel, rx).await });
        tokio::time::timeout(Duration::from_secs(2), async {
            while count.load(std::sync::atomic::Ordering::SeqCst) == 0 {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
        assert_eq!(count.load(std::sync::atomic::Ordering::SeqCst), 1);
        tx.send(1).unwrap();
        tokio::time::timeout(Duration::from_secs(2), async {
            while count.load(std::sync::atomic::Ordering::SeqCst) < 2 {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        pending.abort();
        assert!(pending.await.unwrap_err().is_cancelled());
        task.await.unwrap();
    }
}
