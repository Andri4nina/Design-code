//! Extension Host Node.js lancé en sidecar (serveur VSCodium « REH », licence MIT).
//!
//! - écoute uniquement sur 127.0.0.1, sur un port libre choisi au démarrage ;
//! - protégé par un jeton de connexion aléatoire transmis au WebView par une commande Tauri ;
//! - arrêté à la fermeture de l'application.

use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct ExtHostInfo {
    pub port: u16,
    pub token: String,
    /// Chemin du dossier de travail au format URI (`/E:/dossier` sous Windows).
    pub workspace: String,
}

#[derive(Default)]
pub struct ExtHostState {
    child: Mutex<Option<Child>>,
    info: Mutex<Option<ExtHostInfo>>,
    error: Mutex<Option<String>>,
}

impl ExtHostState {
    pub fn info(&self) -> Result<ExtHostInfo, String> {
        if let Some(info) = self.info.lock().unwrap().clone() {
            return Ok(info);
        }
        Err(self
            .error
            .lock()
            .unwrap()
            .clone()
            .unwrap_or_else(|| "extension host non démarré".into()))
    }

    pub fn start(&self, data_dir: PathBuf) {
        match spawn(data_dir) {
            Ok((child, info)) => {
                log::info!("extension host prêt sur 127.0.0.1:{}", info.port);
                *self.child.lock().unwrap() = Some(child);
                *self.info.lock().unwrap() = Some(info);
            }
            Err(e) => {
                log::warn!("extension host indisponible : {e}");
                *self.error.lock().unwrap() = Some(e);
            }
        }
    }

    pub fn stop(&self) {
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// Dossier du serveur : variable `DESIGN_CODE_EXT_HOST_DIR`, sinon `src-tauri/ext-host` (développement).
fn server_dir() -> PathBuf {
    std::env::var_os("DESIGN_CODE_EXT_HOST_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("ext-host"))
}

/// Dossier ouvert : variable `DESIGN_CODE_WORKSPACE`, sinon les fichiers d'essai du prototype.
fn workspace_dir() -> PathBuf {
    std::env::var_os("DESIGN_CODE_WORKSPACE")
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../prototype-fixtures"))
}

fn to_uri_path(path: &Path) -> String {
    let s = dunce::canonicalize(path)
        .unwrap_or_else(|_| path.to_path_buf())
        .to_string_lossy()
        .replace('\\', "/");
    if s.starts_with('/') { s } else { format!("/{s}") }
}

fn free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    Ok(listener.local_addr().map_err(|e| e.to_string())?.port())
}

fn spawn(data_dir: PathBuf) -> Result<(Child, ExtHostInfo), String> {
    let dir = server_dir();
    let node = dir.join(if cfg!(windows) { "node.exe" } else { "node" });
    let main = dir.join("out").join("server-main.js");
    if !node.exists() || !main.exists() {
        return Err(format!(
            "serveur introuvable dans {} — lancer `npm run ext-host:fetch`",
            dir.display()
        ));
    }

    let port = free_port()?;
    let token = uuid::Uuid::new_v4().simple().to_string();
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;

    let mut cmd = Command::new(&node);
    cmd.arg(&main)
        .args(["--host", "127.0.0.1", "--port", &port.to_string()])
        .args(["--connection-token", &token])
        .arg("--accept-server-license-terms")
        .arg("--server-data-dir")
        .arg(&data_dir)
        .arg("--extensions-dir")
        .arg(dir.join("user-extensions"))
        .current_dir(&dir)
        .stdin(Stdio::null())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().map_err(|e| format!("lancement impossible : {e}"))?;

    // Attendre que le port accepte les connexions (20 s max)
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(200)).is_ok() {
            break;
        }
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!("le serveur s'est arrêté au démarrage ({status})"));
        }
        if Instant::now() > deadline {
            let _ = child.kill();
            return Err("délai de démarrage dépassé".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    }

    Ok((
        child,
        ExtHostInfo {
            port,
            token,
            workspace: to_uri_path(&workspace_dir()),
        },
    ))
}
