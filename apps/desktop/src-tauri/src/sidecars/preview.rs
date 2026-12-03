//! Serveur de développement du projet ouvert (aperçu web).
//!
//! Un seul aperçu à la fois. Le processus et tous ses enfants (bun → vite…) sont rattachés à un
//! Job Object sous Windows : l'arrêt, la fermeture du dossier ou de l'application les tuent tous.
//! La sortie est relayée au WebView par un `Channel` et gardée (500 lignes) pour un rechargement.
use std::collections::VecDeque;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use dc_core::detect::{self, ProjectInfo};
use dc_core::preview::{LogStream, PreviewEvent, PreviewLog, PreviewStatus, strip_ansi};
use dc_core::{IpcError, db, runs};
use tauri::ipc::Channel;

const MAX_LOGS: usize = 500;

struct Shared {
    run_id: String,
    command: String,
    url: Mutex<Option<String>>,
    exit: Mutex<Option<Option<i32>>>,
    /// Arrêt demandé par l'utilisateur (le code de sortie n'a alors pas de sens).
    stopping: AtomicBool,
    logs: Mutex<VecDeque<PreviewLog>>,
    channel: Mutex<Option<Channel<PreviewEvent>>>,
}

impl Shared {
    fn emit(&self, event: PreviewEvent) {
        if let PreviewEvent::Log(log) = &event {
            let mut logs = self.logs.lock().unwrap();
            if logs.len() == MAX_LOGS {
                logs.pop_front();
            }
            logs.push_back(log.clone());
        }
        if let Some(ch) = self.channel.lock().unwrap().as_ref() {
            // WebView rechargé : le canal est mort, l'état reste disponible via `status`.
            let _ = ch.send(event);
        }
    }

    fn system(&self, line: impl Into<String>) {
        self.emit(PreviewEvent::Log(PreviewLog {
            stream: LogStream::System,
            line: line.into(),
        }));
    }

    fn ready(&self, url: String) {
        let mut cur = self.url.lock().unwrap();
        if cur.is_none() {
            *cur = Some(url.clone());
            drop(cur);
            self.emit(PreviewEvent::Ready { url });
        }
    }

    fn status(&self) -> PreviewStatus {
        let exit = *self.exit.lock().unwrap();
        PreviewStatus {
            run_id: self.run_id.clone(),
            command: self.command.clone(),
            url: self.url.lock().unwrap().clone(),
            running: exit.is_none(),
            exit_code: exit.flatten(),
            logs: self.logs.lock().unwrap().iter().cloned().collect(),
        }
    }
}

struct Running {
    shared: Arc<Shared>,
    child: Arc<Mutex<Child>>,
    #[cfg(windows)]
    job: Option<win32job::Job>,
}

#[derive(Default)]
pub struct PreviewState(Mutex<Option<Running>>);

/// Ce qu'il faut pour lancer un aperçu.
pub struct StartRequest<'a> {
    pub root: &'a Path,
    pub info: &'a ProjectInfo,
    /// Base `workspace.db`, pour l'historique des exécutions.
    pub workspace_db: PathBuf,
    pub channel: Channel<PreviewEvent>,
}

impl PreviewState {
    pub fn start(&self, req: StartRequest<'_>) -> Result<PreviewStatus, IpcError> {
        self.stop();
        let port = free_port().map_err(|e| IpcError::new("preview.port", e))?;
        let cmd = detect::preview_command(req.info, port).ok_or_else(|| {
            IpcError::new(
                "preview.unsupported",
                "Aucun script « dev » dans le package.json de ce dossier.",
            )
        })?;
        let display = format!("{} {}", cmd.program, cmd.args.join(" "));

        let conn = db::open(&req.workspace_db, db::WORKSPACE)?;
        let run_id = runs::start(&conn, "preview", &display)?;

        let mut command = Command::new(&cmd.program);
        command
            .args(&cmd.args)
            .current_dir(req.root)
            .env("PORT", port.to_string())
            .env("BROWSER", "none")
            .env("FORCE_COLOR", "0")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // Groupe de processus propre, pour arrêter aussi les enfants.
            command.process_group(0);
        }
        let mut child = match command.spawn() {
            Ok(c) => c,
            Err(e) => {
                let _ = runs::finish(&conn, &run_id, None);
                return Err(IpcError::new(
                    "preview.spawn",
                    format!("impossible de lancer « {display} » : {e}"),
                ));
            }
        };
        log::info!("aperçu lancé (pid {}) : {display}", child.id());

        #[cfg(windows)]
        let job = bind_to_job(&child)
            .map_err(|e| log::warn!("Job Object indisponible pour l'aperçu : {e}"))
            .ok();

        let shared = Arc::new(Shared {
            run_id: run_id.clone(),
            command: display.clone(),
            url: Mutex::new(None),
            exit: Mutex::new(None),
            stopping: AtomicBool::new(false),
            logs: Mutex::new(VecDeque::new()),
            channel: Mutex::new(Some(req.channel)),
        });
        shared.system(format!("$ {display}"));
        if !cmd.port_enforced {
            shared.system(format!(
                "Port proposé : {port} (variable PORT). L'URL sera lue dans la sortie si le serveur en choisit un autre."
            ));
        }

        if let Some(out) = child.stdout.take() {
            forward(out, LogStream::Stdout, shared.clone());
        }
        if let Some(err) = child.stderr.take() {
            forward(err, LogStream::Stderr, shared.clone());
        }

        let child = Arc::new(Mutex::new(child));
        watch(
            child.clone(),
            shared.clone(),
            port,
            req.workspace_db,
            run_id,
        );

        let status = shared.status();
        *self.0.lock().unwrap() = Some(Running {
            shared,
            child,
            #[cfg(windows)]
            job,
        });
        Ok(status)
    }

    /// Arrête l'aperçu en cours (et tous ses processus enfants).
    pub fn stop(&self) {
        let Some(running) = self.0.lock().unwrap().take() else {
            return;
        };
        if running.shared.exit.lock().unwrap().is_some() {
            return;
        }
        running.shared.stopping.store(true, Ordering::SeqCst);
        running.shared.system("Arrêt demandé.");
        #[cfg(windows)]
        drop(running.job); // kill-on-close : tout l'arbre de processus
        let mut child = running.child.lock().unwrap();
        #[cfg(unix)]
        {
            let _ = Command::new("kill")
                .args(["-TERM", &format!("-{}", child.id())])
                .status();
        }
        let _ = child.kill();
    }

    /// Rebranche le flux d'événements (après un rechargement du WebView) et renvoie l'état.
    pub fn attach(&self, channel: Channel<PreviewEvent>) -> Option<PreviewStatus> {
        let guard = self.0.lock().unwrap();
        let running = guard.as_ref()?;
        *running.shared.channel.lock().unwrap() = Some(channel);
        Some(running.shared.status())
    }
}

fn forward(stream: impl std::io::Read + Send + 'static, kind: LogStream, shared: Arc<Shared>) {
    use std::io::BufRead;
    std::thread::spawn(move || {
        for line in std::io::BufReader::new(stream)
            .lines()
            .map_while(Result::ok)
        {
            let line = strip_ansi(&line).trim_end().to_owned();
            if line.trim().is_empty() {
                continue;
            }
            if let Some(url) = detect::local_url_in(&line) {
                shared.ready(url);
            }
            shared.emit(PreviewEvent::Log(PreviewLog { stream: kind, line }));
        }
    });
}

/// Surveille le port proposé et la fin du processus.
fn watch(
    child: Arc<Mutex<Child>>,
    shared: Arc<Shared>,
    port: u16,
    db_path: PathBuf,
    run_id: String,
) {
    std::thread::spawn(move || {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        loop {
            let exited = child.lock().unwrap().try_wait();
            match exited {
                Ok(Some(status)) => {
                    let code = if shared.stopping.load(Ordering::SeqCst) {
                        None
                    } else {
                        status.code()
                    };
                    *shared.exit.lock().unwrap() = Some(code);
                    if let Ok(conn) = db::open(&db_path, db::WORKSPACE) {
                        let _ = runs::finish(&conn, &run_id, code);
                    }
                    shared.system(match code {
                        Some(c) => format!("Processus terminé (code {c})."),
                        None => "Processus arrêté.".to_owned(),
                    });
                    shared.emit(PreviewEvent::Exited { code });
                    log::info!("aperçu terminé ({status})");
                    return;
                }
                Ok(None) => {}
                Err(e) => {
                    log::warn!("aperçu : état du processus illisible : {e}");
                    return;
                }
            }
            if shared.url.lock().unwrap().is_none()
                && TcpStream::connect_timeout(&addr, Duration::from_millis(150)).is_ok()
            {
                shared.ready(format!("http://127.0.0.1:{port}/"));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    });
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

fn free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    Ok(listener.local_addr().map_err(|e| e.to_string())?.port())
}
