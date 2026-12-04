//! Moteur métier de Design Code, indépendant de Tauri (cf. ADR 0006).
//!
//! Le pont `apps/desktop/src-tauri` ne fait qu'exposer ces fonctions au WebView.
//! Les types marqués `#[ts(export)]` sont générés en TypeScript par `cargo test -p dc-core`
//! dans `apps/desktop/src/ipc/generated/`.

pub mod ai;
pub mod ci;
pub mod db;
pub mod detect;
pub mod error;
pub mod ext_host;
pub mod git;
pub mod preview;
pub mod quality;
pub mod runs;
pub mod scm;
pub mod tasks;
pub mod testing;
pub mod update;
pub mod visual;
pub mod workspace;

pub use error::{CoreError, IpcError, Result};
pub use tasks::Tasks;
pub use workspace::{Workspace, Workspaces};
