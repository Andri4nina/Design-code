//! Exécution des tests du projet ouvert (une exécution à la fois).
//!
//! Le processus est lancé comme l'aperçu (Job Object, sans console), sa sortie est relayée au
//! WebView, puis le rapport (JSON, JUnit ou texte cargo) est lu à la fin et envoyé en un bloc.
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use dc_core::detect::PackageManager;
use dc_core::preview::{LogStream, PreviewLog, strip_ansi};
use dc_core::testing::{
    self, CargoCollector, ReportSource, TestEvent, TestReport, TestRunner, TestStatusSnapshot,
};
use dc_core::{IpcError, db, runs};
use tauri::ipc::Channel;

use super::process::{self, Group};

const MAX_LOGS: usize = 2000;

#[derive(Default)]
struct Outcome {
    exit_code: Option<i32>,
    report: Option<TestReport>,
    error: Option<String>,
    duration_ms: Option<f64>,
}

struct Shared {
    runner: TestRunner,
    command: String,
    running: AtomicBool,
    stopping: AtomicBool,
    outcome: Mutex<Outcome>,
    logs: Mutex<VecDeque<PreviewLog>>,
    channel: Mutex<Option<Channel<TestEvent>>>,
    cargo: Mutex<CargoCollector>,
}

impl Shared {
    fn emit(&self, event: TestEvent) {
        if let TestEvent::Log(log) = &event {
            let mut logs = self.logs.lock().unwrap();
            if logs.len() == MAX_LOGS {
                logs.pop_front();
            }
            logs.push_back(log.clone());
        }
        if let Some(ch) = self.channel.lock().unwrap().as_ref() {
            let _ = ch.send(event);
        }
    }

    fn log(&self, stream: LogStream, line: impl Into<String>) {
        self.emit(TestEvent::Log(PreviewLog {
            stream,
            line: line.into(),
        }));
    }

    fn snapshot(&self) -> TestStatusSnapshot {
        let o = self.outcome.lock().unwrap();
        TestStatusSnapshot {
            runner: self.runner,
            command: self.command.clone(),
            running: self.running.load(Ordering::SeqCst),
            exit_code: o.exit_code,
            report: o.report.clone(),
            error: o.error.clone(),
            duration_ms: o.duration_ms,
            logs: self.logs.lock().unwrap().iter().cloned().collect(),
        }
    }
}

struct Run {
    shared: Arc<Shared>,
    child: Arc<Mutex<Child>>,
    group: Option<Group>,
}

#[derive(Default)]
pub struct TestsState(Mutex<Option<Run>>);

pub struct StartRequest<'a> {
    pub root: &'a Path,
    pub runner: TestRunner,
    pub package_manager: Option<PackageManager>,
    pub workspace_db: PathBuf,
    pub channel: Channel<TestEvent>,
}

impl TestsState {
    pub fn start(&self, req: StartRequest<'_>) -> Result<TestStatusSnapshot, IpcError> {
        self.stop();
        let report_path = std::env::temp_dir().join(format!(
            "design-code-tests-{}.{}",
            uuid::Uuid::now_v7(),
            if req.runner == TestRunner::Bun {
                "xml"
            } else {
                "json"
            }
        ));
        let cmd = testing::test_command(req.runner, req.package_manager, &report_path);

        let conn = db::open(&req.workspace_db, db::WORKSPACE)?;
        let run_id = runs::start(&conn, "test", &cmd.display)?;

        let mut command = Command::new(&cmd.program);
        command
            .args(&cmd.args)
            .envs(cmd.env.iter().map(|(k, v)| (k, v)))
            .current_dir(req.root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let (mut child, group) = match process::spawn(&mut command) {
            Ok(p) => p.into_parts(),
            Err(e) => {
                let _ = runs::finish(&conn, &run_id, None);
                return Err(IpcError::new(
                    "tests.spawn",
                    format!("impossible de lancer « {} » : {e}", cmd.display),
                ));
            }
        };
        log::info!("tests lancés (pid {}) : {}", child.id(), cmd.display);

        let shared = Arc::new(Shared {
            runner: req.runner,
            command: cmd.display.clone(),
            running: AtomicBool::new(true),
            stopping: AtomicBool::new(false),
            outcome: Mutex::new(Outcome::default()),
            logs: Mutex::new(VecDeque::new()),
            channel: Mutex::new(Some(req.channel)),
            cargo: Mutex::new(CargoCollector::default()),
        });
        shared.log(LogStream::System, format!("$ {}", cmd.display));

        let readers = [
            child
                .stdout
                .take()
                .map(|s| forward(s, LogStream::Stdout, shared.clone())),
            child
                .stderr
                .take()
                .map(|s| forward(s, LogStream::Stderr, shared.clone())),
        ];
        let child = Arc::new(Mutex::new(child));
        watch(Watch {
            child: child.clone(),
            shared: shared.clone(),
            readers,
            report: cmd.report,
            root: req.root.to_path_buf(),
            db_path: req.workspace_db,
            run_id,
            started: Instant::now(),
        });

        let snapshot = shared.snapshot();
        *self.0.lock().unwrap() = Some(Run {
            shared,
            child,
            group: Some(group),
        });
        Ok(snapshot)
    }

    /// Arrête l'exécution en cours (et tous ses processus enfants).
    pub fn stop(&self) {
        let mut guard = self.0.lock().unwrap();
        let Some(run) = guard.as_mut() else { return };
        if !run.shared.running.load(Ordering::SeqCst) {
            return;
        }
        if let Some(group) = run.group.take() {
            run.shared.stopping.store(true, Ordering::SeqCst);
            run.shared.log(LogStream::System, "Arrêt demandé.");
            group.kill(&mut run.child.lock().unwrap());
        }
    }

    /// Arrête l'exécution et oublie ses résultats (changement de dossier).
    pub fn reset(&self) {
        self.stop();
        self.0.lock().unwrap().take();
    }

    /// Rebranche le flux (après un rechargement du WebView) et renvoie le dernier état connu.
    pub fn attach(&self, channel: Channel<TestEvent>) -> Option<TestStatusSnapshot> {
        let guard = self.0.lock().unwrap();
        let run = guard.as_ref()?;
        *run.shared.channel.lock().unwrap() = Some(channel);
        Some(run.shared.snapshot())
    }
}

fn forward(
    stream: impl std::io::Read + Send + 'static,
    kind: LogStream,
    shared: Arc<Shared>,
) -> std::thread::JoinHandle<()> {
    use std::io::BufRead;
    std::thread::spawn(move || {
        for line in std::io::BufReader::new(stream)
            .lines()
            .map_while(Result::ok)
        {
            let line = strip_ansi(&line).trim_end().to_owned();
            if shared.runner == TestRunner::Cargo {
                let mut cargo = shared.cargo.lock().unwrap();
                match kind {
                    LogStream::Stdout => cargo.stdout_line(&line),
                    _ => cargo.stderr_line(&line),
                }
            }
            if !line.trim().is_empty() {
                shared.log(kind, line);
            }
        }
    })
}

struct Watch {
    child: Arc<Mutex<Child>>,
    shared: Arc<Shared>,
    readers: [Option<std::thread::JoinHandle<()>>; 2],
    report: ReportSource,
    root: PathBuf,
    db_path: PathBuf,
    run_id: String,
    started: Instant,
}

/// Attend la fin du processus, lit le rapport et envoie le résultat.
fn watch(w: Watch) {
    std::thread::spawn(move || {
        let status = loop {
            match w.child.lock().unwrap().try_wait() {
                Ok(Some(status)) => break Some(status),
                Ok(None) => {}
                Err(e) => {
                    log::warn!("tests : état du processus illisible : {e}");
                    break None;
                }
            }
            std::thread::sleep(Duration::from_millis(200));
        };
        // Toute la sortie doit être lue avant d'analyser les résultats de cargo.
        for reader in w.readers.into_iter().flatten() {
            let _ = reader.join();
        }
        let stopped = w.shared.stopping.load(Ordering::SeqCst);
        let exit_code = if stopped {
            None
        } else {
            status.and_then(|s| s.code())
        };
        let duration_ms = w.started.elapsed().as_secs_f64() * 1000.0;

        let (report, error) = if stopped {
            (None, Some("Exécution arrêtée.".to_owned()))
        } else {
            match read_report(&w.report, w.shared.runner, &w.root, &w.shared) {
                Ok(r) => (Some(r), None),
                Err(e) => (None, Some(e)),
            }
        };
        if let ReportSource::JestJson(p) | ReportSource::Junit(p) = &w.report {
            let _ = std::fs::remove_file(p);
        }
        if let Ok(conn) = db::open(&w.db_path, db::WORKSPACE) {
            let _ = runs::finish(&conn, &w.run_id, exit_code);
        }
        {
            let mut o = w.shared.outcome.lock().unwrap();
            *o = Outcome {
                exit_code,
                report: report.clone(),
                error: error.clone(),
                duration_ms: Some(duration_ms),
            };
        }
        w.shared.running.store(false, Ordering::SeqCst);
        w.shared.log(
            LogStream::System,
            match exit_code {
                Some(c) => format!("Processus terminé (code {c})."),
                None => "Processus arrêté.".to_owned(),
            },
        );
        w.shared.emit(TestEvent::Finished {
            exit_code,
            report,
            error,
            duration_ms,
        });
        log::info!("tests terminés (code {exit_code:?})");
    });
}

fn read_report(
    source: &ReportSource,
    runner: TestRunner,
    root: &Path,
    shared: &Shared,
) -> Result<TestReport, String> {
    let missing = |p: &Path, e: std::io::Error| {
        format!(
            "Aucun rapport de tests produit ({} : {e}). Consultez la sortie : le lanceur a peut-être échoué avant d'exécuter les tests.",
            p.display()
        )
    };
    match source {
        ReportSource::JestJson(p) => {
            let raw = std::fs::read_to_string(p).map_err(|e| missing(p, e))?;
            testing::parse_jest_json(&raw, runner, root).map_err(|e| e.to_string())
        }
        ReportSource::Junit(p) => {
            let raw = std::fs::read_to_string(p).map_err(|e| missing(p, e))?;
            testing::parse_junit(&raw, runner, root).map_err(|e| e.to_string())
        }
        ReportSource::CargoText => {
            let collector = std::mem::take(&mut *shared.cargo.lock().unwrap());
            if collector.has_results() {
                Ok(collector.finish(root))
            } else {
                Err(
                    "Aucun résultat de test dans la sortie de cargo (erreur de compilation ?)."
                        .into(),
                )
            }
        }
    }
}
