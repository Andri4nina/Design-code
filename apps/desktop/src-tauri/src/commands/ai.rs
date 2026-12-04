//! Agent IA : fournisseurs, clés (trousseau du système), modèles, réponses en streaming,
//! commandes lancées par l'agent après accord de l'utilisateur.

use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use dc_core::IpcError;
use dc_core::ai::{self, AiChatRequest, AiCommandOutput, AiEvent, AiModel, AiProvider};
use tauri::State;
use tauri::ipc::Channel;

use crate::sidecars::process;
use crate::state::CurrentWorkspace;

/// Réponses en cours, annulables par leur identifiant.
#[derive(Default)]
pub struct AiState(Mutex<HashMap<String, tokio::task::AbortHandle>>);

#[tauri::command]
pub async fn ai_providers() -> Vec<AiProvider> {
    tauri::async_runtime::spawn_blocking(ai::client::providers)
        .await
        .unwrap_or_default()
}

/// Enregistre ou efface (clé vide) la clé d'un fournisseur.
#[tauri::command]
pub async fn ai_set_key(
    provider: String,
    key: Option<String>,
    base_url: Option<String>,
) -> Result<(), IpcError> {
    tauri::async_runtime::spawn_blocking(move || ai::client::set_key(&provider, key, base_url))
        .await
        .map_err(|e| IpcError::new("ai.internal", e.to_string()))?
        .map_err(Into::into)
}

#[tauri::command]
pub async fn ai_models(provider: String) -> Result<Vec<AiModel>, IpcError> {
    Ok(ai::client::models(&provider).await?)
}

/// Réponse en streaming sur `channel` ; se termine par `done` (aussi après `ai_cancel`).
#[tauri::command]
pub async fn ai_chat(
    state: State<'_, AiState>,
    request: AiChatRequest,
    channel: Channel<AiEvent>,
) -> Result<(), IpcError> {
    let id = request.id.clone();
    let events = channel.clone();
    let handle = tauri::async_runtime::spawn(async move {
        ai::client::chat(&request, |e| {
            let _ = events.send(e);
        })
        .await
    });
    let abort = handle.inner().abort_handle();
    state.0.lock().unwrap().insert(id.clone(), abort);
    let outcome = handle.await;
    state.0.lock().unwrap().remove(&id);
    match outcome {
        Ok(result) => Ok(result?),
        // Tâche annulée : fin propre, sans erreur.
        Err(_) => {
            let _ = channel.send(AiEvent::Done {
                tool_calls: vec![],
                finish_reason: Some("cancelled".into()),
            });
            Ok(())
        }
    }
}

#[tauri::command]
pub fn ai_cancel(state: State<'_, AiState>, id: String) {
    if let Some(h) = state.0.lock().unwrap().remove(&id) {
        h.abort();
    }
}

const COMMAND_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_OUTPUT: usize = 30_000;

/// Lance `command` dans le dossier ouvert (approuvé), après accord explicite dans l'interface.
#[tauri::command]
pub async fn ai_run_command(
    current: State<'_, CurrentWorkspace>,
    command: String,
) -> Result<AiCommandOutput, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    if !w.trusted {
        return Err(IpcError::new(
            "workspace.untrusted",
            "L'agent ne lance pas de commande dans un dossier en mode restreint.",
        ));
    }
    let cwd = PathBuf::from(&w.path);
    tauri::async_runtime::spawn_blocking(move || run(&cwd, &command))
        .await
        .map_err(|e| IpcError::new("ai.internal", e.to_string()))?
}

fn run(cwd: &std::path::Path, command: &str) -> Result<AiCommandOutput, IpcError> {
    let mut cmd = if cfg!(windows) {
        let mut c = Command::new("cmd");
        c.args(["/D", "/S", "/C", command]);
        c
    } else {
        let mut c = Command::new("sh");
        c.args(["-c", command]);
        c
    };
    cmd.current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let supervised =
        process::spawn(&mut cmd).map_err(|e| IpcError::new("ai.command", e.to_string()))?;
    let (mut child, group) = supervised.into_parts();
    let output = std::sync::Arc::new(Mutex::new(Vec::<u8>::new()));
    let readers: Vec<_> = [
        child
            .stdout
            .take()
            .map(|s| Box::new(s) as Box<dyn Read + Send>),
        child
            .stderr
            .take()
            .map(|s| Box::new(s) as Box<dyn Read + Send>),
    ]
    .into_iter()
    .flatten()
    .map(|mut pipe| {
        let out = output.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            while let Ok(n) = pipe.read(&mut buf) {
                if n == 0 {
                    break;
                }
                out.lock().unwrap().extend_from_slice(&buf[..n]);
            }
        })
    })
    .collect();

    let start = Instant::now();
    let mut timed_out = false;
    let status = loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|e| IpcError::new("ai.command", e.to_string()))?
        {
            break Some(status);
        }
        if start.elapsed() > COMMAND_TIMEOUT {
            timed_out = true;
            group.kill(&mut child);
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    for r in readers {
        let _ = r.join();
    }
    let bytes = output.lock().unwrap().clone();
    let text = String::from_utf8_lossy(&bytes);
    let truncated = text.len() > MAX_OUTPUT;
    let output = if truncated {
        let mut cut = text.len() - MAX_OUTPUT;
        while !text.is_char_boundary(cut) {
            cut += 1;
        }
        text[cut..].to_string()
    } else {
        text.into_owned()
    };
    Ok(AiCommandOutput {
        exit_code: status.and_then(|s| s.code()),
        output,
        truncated,
        timed_out,
    })
}
