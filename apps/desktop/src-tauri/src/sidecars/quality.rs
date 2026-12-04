//! Analyse de la qualité du code du projet ouvert (une analyse à la fois).
//!
//! Les analyseurs sont lancés l'un après l'autre, comme les tests (Job Object, sans console) ;
//! leur sortie utile est relayée au WebView, puis les résultats sont lus et envoyés en un bloc.
use std::collections::VecDeque;
use std::io::{BufRead, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use dc_core::detect::PackageManager;
use dc_core::preview::{LogStream, PreviewLog, strip_ansi};
use dc_core::quality::{
    self, IssueSeverity, QualityAnalyzer, QualityEvent, QualityIssue, QualityReport,
    QualityStatusSnapshot, QualityStep, StepOutput,
};
use dc_core::{IpcError, db, runs};
use tauri::ipc::Channel;

use super::process::{self, Group};

const MAX_LOGS: usize = 2000;

#[derive(Default)]
struct Outcome {
    report: Option<QualityReport>,
    error: Option<String>,
    duration_ms: Option<f64>,
}

struct Shared {
    running: AtomicBool,
    stopping: AtomicBool,
    current: Mutex<Option<QualityAnalyzer>>,
    outcome: Mutex<Outcome>,
    logs: Mutex<VecDeque<PreviewLog>>,
    channel: Mutex<Option<Channel<QualityEvent>>>,
    /// Processus en cours et son groupe (pour l'arrêt).
    process: Mutex<Option<(Arc<Mutex<Child>>, Group)>>,
}

impl Shared {
    fn emit(&self, event: QualityEvent) {
        if let QualityEvent::Log(log) = &event {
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
        self.emit(QualityEvent::Log(PreviewLog {
            stream,
            line: line.into(),
        }));
    }

    fn snapshot(&self) -> QualityStatusSnapshot {
        let o = self.outcome.lock().unwrap();
        QualityStatusSnapshot {
            running: self.running.load(Ordering::SeqCst),
            current: *self.current.lock().unwrap(),
            report: o.report.clone(),
            error: o.error.clone(),
            duration_ms: o.duration_ms,
            logs: self.logs.lock().unwrap().iter().cloned().collect(),
        }
    }
}

#[derive(Default)]
pub struct QualityState(Mutex<Option<Arc<Shared>>>);

pub struct StartRequest {
    pub root: PathBuf,
    pub analyzers: Vec<QualityAnalyzer>,
    pub package_manager: Option<PackageManager>,
    pub workspace_db: PathBuf,
    pub channel: Channel<QualityEvent>,
}

impl QualityState {
    pub fn start(&self, req: StartRequest) -> Result<QualityStatusSnapshot, IpcError> {
        self.stop();
        // Étapes préparées avant de lancer quoi que ce soit : une configuration illisible est
        // signalée tout de suite.
        let mut steps = Vec::new();
        let mut reports = Vec::new();
        for &analyzer in &req.analyzers {
            let report = std::env::temp_dir()
                .join(format!("design-code-quality-{}.json", uuid::Uuid::now_v7()));
            steps.extend(quality::analyzer_steps(
                analyzer,
                &req.root,
                req.package_manager,
                &report,
            )?);
            reports.push(report);
        }
        let display = steps
            .iter()
            .map(|s| s.display.as_str())
            .collect::<Vec<_>>()
            .join(" && ");
        let conn = db::open(&req.workspace_db, db::WORKSPACE)?;
        let run_id = runs::start(&conn, "quality", &display)?;

        let shared = Arc::new(Shared {
            running: AtomicBool::new(true),
            stopping: AtomicBool::new(false),
            current: Mutex::new(None),
            outcome: Mutex::new(Outcome::default()),
            logs: Mutex::new(VecDeque::new()),
            channel: Mutex::new(Some(req.channel)),
            process: Mutex::new(None),
        });
        *self.0.lock().unwrap() = Some(shared.clone());

        let worker = shared.clone();
        std::thread::spawn(move || {
            let started = Instant::now();
            let mut done = Vec::new();
            let mut issues = Vec::new();
            let mut failures = Vec::new();
            for step in &steps {
                if worker.stopping.load(Ordering::SeqCst) {
                    break;
                }
                *worker.current.lock().unwrap() = Some(step.analyzer);
                worker.emit(QualityEvent::Step {
                    analyzer: step.analyzer,
                });
                match run_step(step, &req.root, &worker) {
                    Ok(found) => {
                        issues.extend(found);
                        if !done.contains(&step.analyzer) {
                            done.push(step.analyzer);
                        }
                    }
                    Err(e) => failures.push(e),
                }
            }
            for report in &reports {
                let _ = std::fs::remove_file(report);
            }
            let stopped = worker.stopping.load(Ordering::SeqCst);
            let duration_ms = started.elapsed().as_secs_f64() * 1000.0;
            let (report, error) = if stopped {
                (None, Some("Analyse arrêtée.".to_owned()))
            } else {
                (Some(QualityReport::new(done, issues, failures)), None)
            };
            if let Ok(conn) = db::open(&req.workspace_db, db::WORKSPACE) {
                let code = report.as_ref().map(|r| i32::from(r.errors > 0));
                let _ = runs::finish(&conn, &run_id, code);
            }
            *worker.outcome.lock().unwrap() = Outcome {
                report: report.clone(),
                error: error.clone(),
                duration_ms: Some(duration_ms),
            };
            *worker.current.lock().unwrap() = None;
            worker.running.store(false, Ordering::SeqCst);
            worker.log(
                LogStream::System,
                if stopped {
                    "Analyse arrêtée.".to_owned()
                } else {
                    "Analyse terminée.".to_owned()
                },
            );
            worker.emit(QualityEvent::Finished {
                report,
                error,
                duration_ms,
            });
        });
        Ok(shared.snapshot())
    }

    /// Arrête l'analyse en cours (et tous les processus de l'analyseur).
    pub fn stop(&self) {
        let guard = self.0.lock().unwrap();
        let Some(shared) = guard.as_ref() else { return };
        if !shared.running.load(Ordering::SeqCst) {
            return;
        }
        shared.stopping.store(true, Ordering::SeqCst);
        if let Some((child, group)) = shared.process.lock().unwrap().take() {
            shared.log(LogStream::System, "Arrêt demandé.");
            group.kill(&mut child.lock().unwrap());
        }
    }

    /// Arrête l'analyse et oublie ses résultats (changement de dossier).
    pub fn reset(&self) {
        self.stop();
        self.0.lock().unwrap().take();
    }

    /// Rebranche le flux (après un rechargement du WebView) et renvoie le dernier état connu.
    pub fn attach(&self, channel: Channel<QualityEvent>) -> Option<QualityStatusSnapshot> {
        let guard = self.0.lock().unwrap();
        let shared = guard.as_ref()?;
        *shared.channel.lock().unwrap() = Some(channel);
        Some(shared.snapshot())
    }
}

/// Lance une étape, attend sa fin et lit ses résultats.
fn run_step(
    step: &QualityStep,
    root: &Path,
    shared: &Arc<Shared>,
) -> Result<Vec<QualityIssue>, String> {
    let label = step.analyzer.label();
    shared.log(LogStream::System, format!("$ {}", step.display));
    let mut command = Command::new(&step.program);
    command
        .args(&step.args)
        .envs(step.env.iter().map(|(k, v)| (k, v)))
        .current_dir(root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let (mut child, group) = process::spawn(&mut command)
        .map_err(|e| format!("{label} : impossible de lancer « {} » ({e}).", step.display))?
        .into_parts();

    // Sortie standard : gardée pour l'analyse ; affichée sauf le JSON de cargo (illisible).
    let show_stdout = step.analyzer != QualityAnalyzer::Clippy;
    let stdout = child.stdout.take().map(|s| {
        let shared = shared.clone();
        std::thread::spawn(move || {
            let mut all = String::new();
            for line in std::io::BufReader::new(s).lines().map_while(Result::ok) {
                if show_stdout && !line.trim().is_empty() {
                    shared.log(LogStream::Stdout, strip_ansi(&line).trim_end().to_owned());
                }
                all.push_str(&line);
                all.push('\n');
            }
            all
        })
    });
    // Erreurs (progression de cargo, plantage d'ESLint…) : affichées, fin gardée pour le message.
    let stderr = child.stderr.take().map(|s| {
        let shared = shared.clone();
        std::thread::spawn(move || {
            let mut tail: VecDeque<String> = VecDeque::new();
            let mut raw = Vec::new();
            let mut reader = std::io::BufReader::new(s);
            let _ = reader.read_to_end(&mut raw);
            for line in String::from_utf8_lossy(&raw).lines() {
                let line = strip_ansi(line).trim_end().to_owned();
                if line.trim().is_empty() {
                    continue;
                }
                shared.log(LogStream::Stderr, line.clone());
                if tail.len() == 4 {
                    tail.pop_front();
                }
                tail.push_back(line);
            }
            tail.into_iter().collect::<Vec<_>>().join("\n")
        })
    });

    let child = Arc::new(Mutex::new(child));
    *shared.process.lock().unwrap() = Some((child.clone(), group));
    let status = loop {
        match child.lock().unwrap().try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(_) => break None,
        }
        std::thread::sleep(Duration::from_millis(200));
    };
    shared.process.lock().unwrap().take();
    let out = stdout.and_then(|h| h.join().ok()).unwrap_or_default();
    let err_tail = stderr.and_then(|h| h.join().ok()).unwrap_or_default();
    if shared.stopping.load(Ordering::SeqCst) {
        return Ok(Vec::new());
    }
    let code = status.and_then(|s| s.code());
    let failed = |what: &str| {
        let mut msg = format!(
            "{label} : {what} (code {}).",
            code.map_or("inconnu".into(), |c| c.to_string())
        );
        if !err_tail.is_empty() {
            msg.push('\n');
            msg.push_str(&err_tail);
        }
        msg
    };

    match (&step.output, step.analyzer) {
        (StepOutput::File(path), QualityAnalyzer::Eslint) => {
            let raw = std::fs::read_to_string(path)
                .map_err(|_| failed("aucun rapport produit, voir la sortie"))?;
            quality::parse_eslint(&raw, root).map_err(|e| format!("{label} : {e}"))
        }
        (_, QualityAnalyzer::Typescript) => {
            let issues = quality::parse_tsc(&out, root);
            if issues.is_empty() && code.is_some_and(|c| c != 0) {
                return Err(failed("échec sans diagnostic lisible"));
            }
            Ok(issues)
        }
        (_, QualityAnalyzer::Clippy) => {
            let issues = quality::parse_clippy(&out, root);
            let has_error = issues.iter().any(|i| i.severity == IssueSeverity::Error);
            if !has_error && code.is_some_and(|c| c != 0) {
                return Err(failed("échec de cargo clippy"));
            }
            Ok(issues)
        }
        _ => Err(failed("format de sortie inattendu")),
    }
}
