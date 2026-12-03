mod ext_host;

use ext_host::{ExtHostInfo, ExtHostState};
use tauri::{Manager, RunEvent};

/// Informations de connexion à l'Extension Host (port, jeton, dossier ouvert).
#[tauri::command]
async fn ext_host_info(state: tauri::State<'_, ExtHostState>) -> Result<ExtHostInfo, String> {
    state.info()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .manage(ExtHostState::default())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?.join("ext-host-data");
            // Démarré avant l'affichage : le WebView reçoit l'état final via `ext_host_info`.
            app.state::<ExtHostState>().start(data_dir);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![ext_host_info])
        .build(tauri::generate_context!())
        .expect("erreur au démarrage de Design Code");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            handle.state::<ExtHostState>().stop();
        }
    });
}
