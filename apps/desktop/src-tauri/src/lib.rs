mod commands;
mod sidecars;
mod state;

use dc_core::Workspaces;
use sidecars::ext_host::{self, ExtHostDirs, ExtHostState};
use sidecars::preview::PreviewState;
use sidecars::tests::TestsState;
use state::CurrentWorkspace;
use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(ExtHostState::default())
        .manage(CurrentWorkspace::default())
        .manage(PreviewState::default())
        .manage(TestsState::default())
        .manage(sidecars::quality::QualityState::default())
        .manage(commands::ai::AiState::default())
        .manage(commands::update::UpdateState::default())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;

            // Base globale (workspaces, réglages) : sans elle l'application ne démarre pas.
            let workspaces = Workspaces::open(&data_dir)?;
            let initial = match ext_host::forced_workspace() {
                Some(folder) => Some(folder),
                None => workspaces
                    .last_existing()?
                    .map(|w| std::path::PathBuf::from(w.path)),
            };
            if let Some(folder) = initial {
                match workspaces.open_folder(&folder) {
                    Ok(w) => {
                        log::info!("workspace « {} » ({})", w.name, w.id);
                        app.state::<CurrentWorkspace>().set(Some(w));
                    }
                    Err(e) => log::warn!("workspace {} non ouvert : {e}", folder.display()),
                }
            }
            app.manage(workspaces);

            // Démarré avant l'affichage : le WebView reçoit l'état final via `ext_host_info`.
            let dirs = ExtHostDirs::resolve(&data_dir, app.path().resource_dir().ok());
            log::info!(
                "extension host : serveur {}, extensions {}",
                dirs.server.display(),
                dirs.extensions.display()
            );
            app.state::<ExtHostState>().start(dirs);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::ext_host_info,
            commands::workspace_current,
            commands::workspace_open,
            commands::workspace_close,
            commands::workspace_recent,
            commands::workspace_set_trust,
            commands::tasks::tasks_list,
            commands::tasks::task_create,
            commands::tasks::task_update,
            commands::tasks::task_move,
            commands::tasks::task_delete,
            commands::tasks::task_link_add,
            commands::tasks::task_link_remove,
            commands::tasks::task_events,
            commands::tasks::task_start,
            commands::preview::project_detect,
            commands::preview::preview_start,
            commands::preview::preview_stop,
            commands::preview::preview_attach,
            commands::tests::tests_detect,
            commands::tests::tests_run,
            commands::tests::tests_stop,
            commands::tests::tests_attach,
            commands::quality::quality_detect,
            commands::quality::quality_run,
            commands::quality::quality_stop,
            commands::quality::quality_attach,
            commands::ci::ci_info,
            commands::ci::ci_set_token,
            commands::ci::ci_runs,
            commands::ci::ci_jobs,
            commands::ci::ci_rerun_failed,
            commands::ci::ci_job_log,
            commands::ci::ci_workflow,
            commands::visual::visual_locate,
            commands::visual::visual_inspect,
            commands::visual::visual_set_classes,
            commands::scm::scm_status,
            commands::scm::scm_stage,
            commands::scm::scm_unstage,
            commands::scm::scm_discard,
            commands::scm::scm_show,
            commands::scm::scm_diff_staged,
            commands::scm::scm_commit,
            commands::scm::scm_log,
            commands::scm::scm_branches,
            commands::scm::scm_checkout,
            commands::ai::ai_providers,
            commands::ai::ai_set_key,
            commands::ai::ai_models,
            commands::ai::ai_chat,
            commands::ai::ai_cancel,
            commands::ai::ai_run_command,
            commands::update::update_check,
            commands::update::update_install,
        ])
        .build(tauri::generate_context!())
        .expect("erreur au démarrage de Design Code");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            commands::update::stop_sidecars(handle);
        }
    });
}
