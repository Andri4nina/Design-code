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

use dc_core::IpcError;

/// Connexion au serveur (le dossier ouvert est ajouté par la commande `ext_host_info`).
#[derive(Clone)]
pub struct ExtHostConn {
    pub port: u16,
    pub token: String,
}

#[derive(Default)]
pub struct ExtHostState {
    child: Mutex<Option<Child>>,
    /// Windows : Job Object « kill on close » — fermé (donc enfants tués) quand le process Tauri meurt.
    #[cfg(windows)]
    job: Mutex<Option<win32job::Job>>,
    info: Mutex<Option<ExtHostConn>>,
    error: Mutex<Option<String>>,
}

impl ExtHostState {
    pub fn conn(&self) -> Result<ExtHostConn, IpcError> {
        if let Some(info) = self.info.lock().unwrap().clone() {
            return Ok(info);
        }
        Err(self
            .error
            .lock()
            .unwrap()
            .clone()
            .map(|e| IpcError::new("ext_host.unavailable", e))
            .unwrap_or_else(|| IpcError::new("ext_host.not_started", "extension host non démarré")))
    }

    pub fn start(&self, dirs: ExtHostDirs) {
        match spawn(dirs) {
            Ok((child, info, _job)) => {
                log::info!("extension host prêt sur 127.0.0.1:{}", info.port);
                #[cfg(windows)]
                {
                    *self.job.lock().unwrap() = _job;
                }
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

/// Dossiers utilisés par le serveur.
pub struct ExtHostDirs {
    /// Serveur VSCodium (node, `out/server-main.js`, `product.json`).
    pub server: PathBuf,
    /// Données du serveur (journaux, état).
    pub data: PathBuf,
    /// Extensions installées par l'utilisateur.
    pub extensions: PathBuf,
}

impl ExtHostDirs {
    /// - serveur : `DESIGN_CODE_EXT_HOST_DIR`, sinon `src-tauri/ext-host` en développement,
    ///   sinon la ressource `ext-host` de l'application installée ;
    /// - extensions : `src-tauri/ext-host/user-extensions` en développement (extensions de test
    ///   installées par `ext-host:fetch`), sinon `<données>/extensions`, hors du dossier d'installation.
    pub fn resolve(app_data: &Path, resource_dir: Option<PathBuf>) -> Self {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("ext-host");
        let server = std::env::var_os("DESIGN_CODE_EXT_HOST_DIR")
            .map(PathBuf::from)
            .or_else(|| {
                (!cfg!(debug_assertions))
                    .then(|| resource_dir.map(|r| r.join("ext-host")))
                    .flatten()
            })
            .unwrap_or_else(|| dev.clone());
        let extensions = if cfg!(debug_assertions) {
            server.join("user-extensions")
        } else {
            app_data.join("extensions")
        };
        Self {
            server,
            data: app_data.join("ext-host-data"),
            extensions,
        }
    }
}

/// Dossier imposé au démarrage par la variable `DESIGN_CODE_WORKSPACE` (tests, développement).
pub fn forced_workspace() -> Option<PathBuf> {
    std::env::var_os("DESIGN_CODE_WORKSPACE").map(PathBuf::from)
}

/// Origine du WebView : seule origine autorisée (CORS) à lire les ressources des extensions
/// (`/vscode-remote-resource` : grammaires, thèmes, configurations de langage).
///
/// Serveur Vite en `tauri dev`, fichiers embarqués sinon (y compris `tauri build --debug`).
pub fn webview_origin() -> &'static str {
    if tauri::is_dev() {
        "http://localhost:1420"
    } else if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    }
}

/// Le serveur dérive son origine autorisée de `webEndpointUrlTemplate` dans `product.json`.
fn allow_origin(server_dir: &Path, origin: &str) -> Result<(), String> {
    let path = server_dir.join("product.json");
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let mut product: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let template = format!("{origin}/");
    if product["webEndpointUrlTemplate"] != template.as_str() {
        // Application installée : product.json est préparé par `ext-host:bundle`, rien à écrire.
        product["webEndpointUrlTemplate"] = serde_json::Value::String(template);
        let out = serde_json::to_string_pretty(&product).map_err(|e| e.to_string())?;
        std::fs::write(&path, out).map_err(|e| {
            format!(
                "origine du WebView non autorisée dans {} : {e}",
                path.display()
            )
        })?;
    }
    Ok(())
}

#[cfg(windows)]
fn bind_to_job(child: &Child) -> Result<win32job::Job, String> {
    use std::os::windows::io::AsRawHandle;
    let mut limits = win32job::ExtendedLimitInfo::new();
    limits.limit_kill_on_job_close();
    let job = win32job::Job::create_with_limit_info(&limits).map_err(|e| e.to_string())?;
    job.assign_process(child.as_raw_handle() as isize)
        .map_err(|e| e.to_string())?;
    Ok(job)
}

fn forward_lines(stream: impl std::io::Read + Send + 'static, is_err: bool) {
    use std::io::BufRead;
    std::thread::spawn(move || {
        for line in std::io::BufReader::new(stream)
            .lines()
            .map_while(Result::ok)
        {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            if is_err {
                log::warn!(target: "ext_host::server", "{line}");
            } else {
                log::info!(target: "ext_host::server", "{line}");
            }
        }
    });
}

fn free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    Ok(listener.local_addr().map_err(|e| e.to_string())?.port())
}

#[cfg(windows)]
type JobGuard = Option<win32job::Job>;
#[cfg(not(windows))]
type JobGuard = ();

fn spawn(dirs: ExtHostDirs) -> Result<(Child, ExtHostConn, JobGuard), String> {
    let dir = dirs.server;
    let data_dir = dirs.data;
    let node = dir.join(if cfg!(windows) { "node.exe" } else { "node" });
    let main = dir.join("out").join("server-main.js");
    if !node.exists() || !main.exists() {
        return Err(format!(
            "serveur introuvable dans {} — lancer `bun run ext-host:fetch`",
            dir.display()
        ));
    }

    allow_origin(&dir, webview_origin())?;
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
        .arg(&dirs.extensions)
        .current_dir(&dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("lancement impossible : {e}"))?;
    log::info!(
        "extension host lancé (pid {}) sur le port {port}",
        child.id()
    );

    // Rattaché tout de suite : un arrêt brutal pendant le démarrage ne laisse pas d'orphelin.
    #[cfg(windows)]
    let job: JobGuard = bind_to_job(&child)
        .map_err(|e| log::warn!("Job Object indisponible : {e}"))
        .ok();
    #[cfg(not(windows))]
    let job: JobGuard = ();

    // Sortie du serveur → journal de Design Code
    if let Some(out) = child.stdout.take() {
        forward_lines(out, false);
    }
    if let Some(err) = child.stderr.take() {
        forward_lines(err, true);
    }

    // Attendre que le port accepte les connexions (60 s max : premier démarrage plus lent)
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let deadline = Instant::now() + Duration::from_secs(60);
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

    Ok((child, ExtHostConn { port, token }, job))
}
