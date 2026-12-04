//! Mise à jour de l'application (`tauri-plugin-updater`).
//!
//! Le manifeste `latest.json` de la dernière release GitHub donne la version, l'adresse de
//! l'installeur de chaque plateforme et sa signature ; le plugin refuse d'installer un fichier
//! dont la signature ne correspond pas à la clé publique inscrite dans `tauri.conf.json`.

use std::sync::Mutex;

use dc_core::IpcError;
use dc_core::update::{UpdateInfo, UpdateProgress};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::sidecars::ext_host::ExtHostState;
use crate::sidecars::preview::PreviewState;
use crate::sidecars::quality::QualityState;
use crate::sidecars::tests::TestsState;

/// Dernière mise à jour trouvée par `update_check`, installée par `update_install`.
#[derive(Default)]
pub struct UpdateState(Mutex<Option<Update>>);

/// Arrête les processus lancés par l'application (aussi fait à la fermeture normale).
pub fn stop_sidecars(app: &AppHandle) {
    app.state::<PreviewState>().stop();
    app.state::<TestsState>().stop();
    app.state::<QualityState>().stop();
    app.state::<ExtHostState>().stop();
}

/// Message en français pour les cas que l'utilisateur peut comprendre (ou corriger).
fn update_error(code: &str, e: tauri_plugin_updater::Error) -> IpcError {
    use tauri_plugin_updater::Error as E;
    let message = match &e {
        E::Minisign(_) | E::Base64(_) | E::SignatureUtf8(_) => {
            "la signature de l'installeur ne correspond pas : fichier refusé, rien n'a été installé"
                .to_owned()
        }
        E::Reqwest(_) | E::Network(_) => format!("serveur de mises à jour injoignable ({e})"),
        E::ReleaseNotFound => "aucune version publiée trouvée".to_owned(),
        E::TargetNotFound(_) | E::TargetsNotFound(_) => {
            "pas encore de mise à jour pour ce système".to_owned()
        }
        _ => e.to_string(),
    };
    IpcError::new(code, message)
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, IpcError> {
    let handle = app.clone();
    app.updater_builder()
        // Sous Windows, l'installeur est lancé puis l'application quitte avec `exit(0)`, sans
        // passer par `RunEvent::Exit` : on arrête d'abord le serveur d'extensions et l'aperçu,
        // dont les fichiers vont être remplacés.
        .on_before_exit(move || stop_sidecars(&handle))
        .build()
        .map_err(|e| IpcError::new("update.config", e.to_string()))
}

/// Cherche une version plus récente (`null` si l'application est à jour).
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    state: State<'_, UpdateState>,
) -> Result<Option<UpdateInfo>, IpcError> {
    let found = updater(&app)?
        .check()
        .await
        .map_err(|e| update_error("update.check", e))?;
    let info = found.as_ref().map(|u| UpdateInfo {
        current: u.current_version.clone(),
        version: u.version.clone(),
        notes: u.body.clone().filter(|n| !n.trim().is_empty()),
        date: u.raw_json["pub_date"].as_str().map(str::to_owned),
    });
    *state.0.lock().unwrap() = found;
    Ok(info)
}

/// Télécharge, vérifie la signature et installe la version trouvée, puis redémarre.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    state: State<'_, UpdateState>,
    channel: Channel<UpdateProgress>,
) -> Result<(), IpcError> {
    let update = state
        .0
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| IpcError::new("update.none", "aucune mise à jour à installer"))?;
    let mut received = 0usize;
    update
        .download_and_install(
            |chunk, total| {
                received += chunk;
                let _ = channel.send(UpdateProgress::Download {
                    received: received as f64,
                    total: total.map(|t| t as f64),
                });
            },
            || {
                let _ = channel.send(UpdateProgress::Install);
            },
        )
        .await
        .map_err(|e| update_error("update.install", e))?;
    // macOS et Linux : fichiers remplacés, on relance la nouvelle version.
    stop_sidecars(&app);
    app.restart();
}
