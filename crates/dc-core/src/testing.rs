//! Tests du projet ouvert : détection des lanceurs, commande à exécuter et lecture des résultats.
//!
//! Aucune commande n'est exécutée ici (c'est le pont Tauri qui lance et surveille le processus).
//! Lanceurs reconnus, chacun avec un rapport lisible par machine :
//! - **Vitest** et **Jest** : rapport JSON (même format) ;
//! - **bun test** : rapport JUnit XML ;
//! - **cargo test** : sortie texte de libtest (le format JSON de libtest n'est pas stable).
use std::path::{Path, PathBuf};

use quick_xml::XmlVersion;
use quick_xml::events::{BytesStart, Event};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::detect::{self, PackageManager};
use crate::preview::PreviewLog;
use crate::{CoreError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TestRunner {
    Vitest,
    Jest,
    Bun,
    Cargo,
}

impl TestRunner {
    pub fn label(self) -> &'static str {
        match self {
            TestRunner::Vitest => "Vitest",
            TestRunner::Jest => "Jest",
            TestRunner::Bun => "bun test",
            TestRunner::Cargo => "cargo test",
        }
    }

    /// Le lanceur vient des dépendances npm du projet (il faut `node_modules`).
    fn needs_node_modules(self) -> bool {
        matches!(self, TestRunner::Vitest | TestRunner::Jest)
    }
}

/// Lanceur disponible dans le dossier, avec la commande qui sera affichée.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TestTarget {
    pub runner: TestRunner,
    pub label: String,
    /// Commande affichée (sans le chemin du rapport temporaire).
    pub command: String,
    /// Dépendances absentes : `<gestionnaire> install` à lancer d'abord.
    pub needs_install: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TestStatus {
    Passed,
    Failed,
    Skipped,
}

/// Emplacement dans le projet (chemin relatif à la racine, séparateurs `/`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct SourceLocation {
    pub path: String,
    pub line: u32,
    pub column: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TestCase {
    /// Nom complet : blocs `describe`/modules puis le test, séparés par « › » ou `::`.
    pub name: String,
    pub status: TestStatus,
    pub duration_ms: Option<f64>,
    /// Message d'échec (assertion, pile d'appels).
    pub message: Option<String>,
    /// Ligne en cause (pour un échec) ou déclaration du test, si connue.
    pub location: Option<SourceLocation>,
}

/// Tests d'un fichier (Vitest, Jest, bun) ou d'une cible cargo (`unittests src/lib.rs`…).
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct TestFile {
    pub path: String,
    pub tests: Vec<TestCase>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TestReport {
    pub runner: TestRunner,
    pub files: Vec<TestFile>,
    pub passed: u32,
    pub failed: u32,
    pub skipped: u32,
}

impl TestReport {
    fn new(runner: TestRunner, files: Vec<TestFile>) -> Self {
        let count = |s| {
            files
                .iter()
                .flat_map(|f| &f.tests)
                .filter(|t| t.status == s)
                .count() as u32
        };
        TestReport {
            runner,
            passed: count(TestStatus::Passed),
            failed: count(TestStatus::Failed),
            skipped: count(TestStatus::Skipped),
            files,
        }
    }
}

/// Événements envoyés pendant une exécution des tests.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export)]
pub enum TestEvent {
    Log(PreviewLog),
    /// Fin du processus. `report` absent si les résultats n'ont pas pu être lus (`error` dit pourquoi).
    Finished {
        #[serde(rename = "exitCode")]
        exit_code: Option<i32>,
        report: Option<TestReport>,
        error: Option<String>,
        #[serde(rename = "durationMs")]
        duration_ms: f64,
    },
}

/// État courant, pour réafficher les tests après un rechargement du WebView.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TestStatusSnapshot {
    pub runner: TestRunner,
    pub command: String,
    pub running: bool,
    pub exit_code: Option<i32>,
    pub report: Option<TestReport>,
    pub error: Option<String>,
    pub duration_ms: Option<f64>,
    pub logs: Vec<PreviewLog>,
}

/// Où lire les résultats une fois le processus terminé.
#[derive(Debug, Clone, PartialEq)]
pub enum ReportSource {
    /// Rapport JSON Vitest/Jest écrit dans ce fichier.
    JestJson(PathBuf),
    /// Rapport JUnit XML écrit dans ce fichier.
    Junit(PathBuf),
    /// Sortie texte de `cargo test` (à donner à [`CargoCollector`]).
    CargoText,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TestCommand {
    pub program: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    pub report: ReportSource,
    /// Commande affichée.
    pub display: String,
}

/// Lanceurs de tests présents à la racine du dossier, du plus probable au moins probable.
pub fn detect_runners(root: &Path) -> Result<Vec<TestTarget>> {
    let mut targets = Vec::new();
    let manifest_path = root.join("package.json");
    if manifest_path.is_file() {
        let raw = std::fs::read_to_string(&manifest_path)?;
        let manifest: Value = serde_json::from_str(&raw)
            .map_err(|e| CoreError::Invalid(format!("package.json illisible : {e}")))?;
        let has_dep = |name: &str| {
            ["dependencies", "devDependencies"]
                .iter()
                .any(|k| manifest.get(k).and_then(|d| d.get(name)).is_some())
        };
        let test_script = manifest
            .pointer("/scripts/test")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim_start()
            .to_owned();
        if has_dep("vitest") || test_script.starts_with("vitest") {
            targets.push(TestRunner::Vitest);
        }
        if has_dep("jest") || test_script.starts_with("jest") {
            targets.push(TestRunner::Jest);
        }
        if test_script.starts_with("bun test") {
            targets.push(TestRunner::Bun);
        }
    }
    if root.join("Cargo.toml").is_file() {
        targets.push(TestRunner::Cargo);
    }
    let pm = detect::detect(root)?.package_manager;
    let node_modules = root.join("node_modules").is_dir();
    Ok(targets
        .into_iter()
        .map(|runner| {
            let cmd = test_command(runner, pm, Path::new("<rapport>"));
            TestTarget {
                runner,
                label: runner.label().to_owned(),
                command: cmd.display,
                needs_install: runner.needs_node_modules() && !node_modules,
            }
        })
        .collect())
}

/// Commande qui lance `runner` en écrivant son rapport dans `report` (si le format en utilise un).
pub fn test_command(runner: TestRunner, pm: Option<PackageManager>, report: &Path) -> TestCommand {
    let report_arg = report.display().to_string();
    let mut env = vec![
        ("CI".to_owned(), "1".to_owned()),
        ("FORCE_COLOR".to_owned(), "0".to_owned()),
        ("NO_COLOR".to_owned(), "1".to_owned()),
    ];
    let (program, args, source): (String, Vec<String>, ReportSource) = match runner {
        TestRunner::Vitest | TestRunner::Jest => {
            let tool: Vec<String> = if runner == TestRunner::Vitest {
                vec![
                    "vitest".into(),
                    "run".into(),
                    "--reporter=default".into(),
                    "--reporter=json".into(),
                    format!("--outputFile.json={report_arg}"),
                ]
            } else {
                vec![
                    "jest".into(),
                    "--json".into(),
                    format!("--outputFile={report_arg}"),
                ]
            };
            let pm = pm.unwrap_or(PackageManager::Npm);
            // Le binaire local du projet, via son gestionnaire de paquets.
            let prefix: Vec<String> = match pm {
                PackageManager::Npm => vec!["exec".into(), "--".into()],
                PackageManager::Pnpm => vec!["exec".into()],
                PackageManager::Yarn => vec![],
                PackageManager::Bun => vec!["x".into()],
            };
            (
                pm.program().to_owned(),
                prefix.into_iter().chain(tool).collect(),
                ReportSource::JestJson(report.to_path_buf()),
            )
        }
        TestRunner::Bun => (
            "bun".into(),
            vec![
                "test".into(),
                "--reporter=junit".into(),
                format!("--reporter-outfile={report_arg}"),
            ],
            ReportSource::Junit(report.to_path_buf()),
        ),
        TestRunner::Cargo => {
            env.push(("CARGO_TERM_COLOR".into(), "never".into()));
            (
                "cargo".into(),
                vec!["test".into(), "--no-fail-fast".into()],
                ReportSource::CargoText,
            )
        }
    };
    // Affichage : nom du programme sans `.cmd`, rapport temporaire masqué.
    let shown_program = program.trim_end_matches(".cmd");
    let shown_args: Vec<&str> = args
        .iter()
        .filter(|a| !a.contains(&report_arg) || report_arg.is_empty())
        .map(String::as_str)
        .collect();
    TestCommand {
        display: format!("{shown_program} {}", shown_args.join(" ")),
        program,
        args,
        env,
        report: source,
    }
}

// ---------------------------------------------------------------------------------------------
// Emplacements dans les messages d'erreur

/// Première position `fichier:ligne[:colonne]` d'un message qui désigne un fichier du projet
/// (hors `node_modules` et `target`).
pub fn locate(message: &str, root: &Path) -> Option<SourceLocation> {
    message
        .split(|c: char| c.is_whitespace() || c == '(' || c == ')')
        .find_map(|token| location_token(token, root))
}

fn location_token(token: &str, root: &Path) -> Option<SourceLocation> {
    let token = token.trim_end_matches([':', ',', '.']);
    let token = token.strip_prefix("file:///").unwrap_or(token);
    // fichier:ligne:colonne, ou fichier:ligne
    let mut parts = token.rsplitn(3, ':');
    let last = parts.next()?;
    let middle = parts.next()?;
    let (path, line, column) = match (middle.parse::<u32>(), last.parse::<u32>()) {
        (Ok(line), Ok(col)) => (parts.next()?, line, Some(col)),
        (Err(_), Ok(line)) => {
            // Pas de colonne : `middle` fait partie du chemin (ex. lecteur `C`).
            let path = token.rsplit_once(':')?.0;
            (path, line, None)
        }
        _ => return None,
    };
    if path.is_empty() || line == 0 {
        return None;
    }
    let rel = relative_path(path, root)?;
    if rel
        .split('/')
        .any(|seg| seg == "node_modules" || seg == "target")
    {
        return None;
    }
    root.join(&rel).is_file().then_some(SourceLocation {
        path: rel,
        line,
        column,
    })
}

/// Chemin relatif à `root` (séparateurs `/`), si `path` est dans le projet.
pub(crate) fn relative_path(path: &str, root: &Path) -> Option<String> {
    let normalized = path.replace('\\', "/");
    let candidate = Path::new(&normalized);
    if !candidate.is_absolute() {
        let clean = normalized.trim_start_matches("./");
        return (!clean.starts_with("../")).then(|| clean.to_owned());
    }
    let root_str = root.to_string_lossy().replace('\\', "/");
    let root_str = root_str.trim_end_matches('/');
    let rest = if cfg!(windows) {
        // Chemins Windows insensibles à la casse (lecteur `c:` / `C:`).
        normalized
            .get(..root_str.len())
            .filter(|p| p.eq_ignore_ascii_case(root_str))
            .map(|_| &normalized[root_str.len()..])
    } else {
        normalized.strip_prefix(root_str)
    }?;
    rest.strip_prefix('/').map(str::to_owned)
}

/// Rend un message d'échec lisible : retire les lignes de pile internes (dépendances, Node),
/// qui noient celles du projet, et raccourcit les chemins du projet en chemins relatifs.
pub fn tidy_message(message: &str, root: &Path) -> String {
    let noise = |line: &str| {
        let l = line.trim_start();
        l.starts_with("at ")
            && (l.contains("node_modules")
                || l.contains("node:internal")
                || l.ends_with("(<anonymous>)")
                || l == "at <anonymous>")
    };
    let kept: Vec<&str> = message.lines().filter(|l| !noise(l)).collect();
    strip_root(kept.join("\n").trim_end(), root)
}

/// Remplace `<racine>\` et `<racine>/` (et `file:///<racine>/`) par rien.
fn strip_root(text: &str, root: &Path) -> String {
    let root_str = root.to_string_lossy();
    let root_str = root_str.trim_end_matches(['/', '\\']);
    if root_str.is_empty() {
        return text.to_owned();
    }
    let forward = root_str.replace('\\', "/");
    let prefixes = [
        format!("file:///{forward}/"),
        format!("{root_str}\\"),
        format!("{forward}/"),
    ];
    let mut out = text.to_owned();
    for prefix in &prefixes {
        out = replace_all(&out, prefix, cfg!(windows));
    }
    out
}

/// Supprime toutes les occurrences de `needle` (sans tenir compte de la casse ASCII si demandé).
fn replace_all(haystack: &str, needle: &str, ignore_case: bool) -> String {
    let (h, n) = if ignore_case {
        (haystack.to_ascii_lowercase(), needle.to_ascii_lowercase())
    } else {
        (haystack.to_owned(), needle.to_owned())
    };
    let mut out = String::with_capacity(haystack.len());
    let mut last = 0;
    for (i, _) in h.match_indices(&n) {
        out.push_str(&haystack[last..i]);
        last = i + n.len();
    }
    out.push_str(&haystack[last..]);
    out
}

fn relative_or_raw(path: &str, root: &Path) -> String {
    relative_path(path, root).unwrap_or_else(|| path.replace('\\', "/"))
}

// ---------------------------------------------------------------------------------------------
// Vitest / Jest (JSON)

/// Lit un rapport JSON Vitest ou Jest.
pub fn parse_jest_json(raw: &str, runner: TestRunner, root: &Path) -> Result<TestReport> {
    let doc: Value = serde_json::from_str(raw)
        .map_err(|e| CoreError::Invalid(format!("rapport de tests illisible : {e}")))?;
    let suites = doc
        .get("testResults")
        .and_then(Value::as_array)
        .ok_or_else(|| CoreError::Invalid("rapport de tests sans « testResults »".into()))?;
    let mut files = Vec::new();
    for suite in suites {
        let path = relative_or_raw(
            suite.get("name").and_then(Value::as_str).unwrap_or("?"),
            root,
        );
        let mut tests: Vec<TestCase> = suite
            .get("assertionResults")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .map(|a| {
                let titles: Vec<&str> = a
                    .get("ancestorTitles")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .chain(a.get("title").and_then(Value::as_str))
                    .collect();
                let status = match a.get("status").and_then(Value::as_str) {
                    Some("passed") => TestStatus::Passed,
                    Some("failed") => TestStatus::Failed,
                    _ => TestStatus::Skipped, // pending, skipped, todo, disabled
                };
                let message = a
                    .get("failureMessages")
                    .and_then(Value::as_array)
                    .map(|m| {
                        m.iter()
                            .filter_map(Value::as_str)
                            .collect::<Vec<_>>()
                            .join("\n")
                    })
                    .filter(|m| !m.is_empty());
                let declared = a.get("location").and_then(|l| {
                    Some(SourceLocation {
                        path: path.clone(),
                        line: l.get("line")?.as_u64()? as u32,
                        column: l.get("column").and_then(Value::as_u64).map(|c| c as u32),
                    })
                });
                TestCase {
                    name: titles.join(" › "),
                    status,
                    duration_ms: a.get("duration").and_then(Value::as_f64),
                    location: message
                        .as_deref()
                        .and_then(|m| locate(m, root))
                        .or(declared),
                    message: message.as_deref().map(|m| tidy_message(m, root)),
                }
            })
            .collect();
        // Fichier qui n'a pas pu s'exécuter (erreur de syntaxe, import manquant…).
        let suite_message = suite
            .get("message")
            .and_then(Value::as_str)
            .filter(|m| !m.trim().is_empty());
        if tests.is_empty()
            && let Some(m) = suite_message
        {
            tests.push(TestCase {
                name: "(chargement du fichier)".into(),
                status: TestStatus::Failed,
                duration_ms: None,
                location: locate(m, root),
                message: Some(tidy_message(m, root)),
            });
        }
        files.push(TestFile { path, tests });
    }
    Ok(TestReport::new(runner, files))
}

// ---------------------------------------------------------------------------------------------
// JUnit XML (bun test)

/// Lit un rapport JUnit XML (`<testcase>` avec `<failure>`, `<error>` ou `<skipped>`).
pub fn parse_junit(raw: &str, runner: TestRunner, root: &Path) -> Result<TestReport> {
    struct Current {
        file: String,
        case: TestCase,
        /// Texte de `<failure>` en cours de lecture (morceaux et références `&#10;`).
        text: Option<String>,
    }
    let invalid = |e: String| CoreError::Invalid(format!("rapport JUnit illisible : {e}"));
    let mut reader = quick_xml::Reader::from_str(raw);
    let mut files: Vec<TestFile> = Vec::new();
    let mut current: Option<Current> = None;

    let attr = |e: &BytesStart, name: &str| -> Option<String> {
        e.attributes()
            .flatten()
            .find(|a| a.key.as_ref() == name)
            .and_then(|a| {
                a.normalized_value(XmlVersion::Implicit1_0)
                    .ok()
                    .map(|v| v.into_owned())
            })
    };
    let start_case = |e: &BytesStart| -> Current {
        let file = relative_or_raw(&attr(e, "file").unwrap_or_default(), root);
        let name = attr(e, "name").unwrap_or_default();
        let class = attr(e, "classname").unwrap_or_default();
        let full = if class.is_empty() || class.replace('\\', "/") == file {
            name
        } else {
            format!("{class} › {name}")
        };
        let line = attr(e, "line").and_then(|l| l.parse::<u32>().ok());
        Current {
            case: TestCase {
                name: full,
                status: TestStatus::Passed,
                duration_ms: attr(e, "time")
                    .and_then(|t| t.parse::<f64>().ok())
                    .map(|s| s * 1000.0),
                message: None,
                location: line
                    .filter(|_| !file.is_empty())
                    .map(|line| SourceLocation {
                        path: file.clone(),
                        line,
                        column: None,
                    }),
            },
            file,
            text: None,
        }
    };
    let finish = |cur: Current, files: &mut Vec<TestFile>| {
        let mut case = cur.case;
        if let Some(m) = case.message.as_deref() {
            if let Some(loc) = locate(m, root) {
                case.location = Some(loc);
            }
            case.message = Some(tidy_message(m, root));
        }
        match files.iter_mut().find(|f| f.path == cur.file) {
            Some(f) => f.tests.push(case),
            None => files.push(TestFile {
                path: cur.file,
                tests: vec![case],
            }),
        }
    };

    loop {
        match reader.read_event().map_err(|e| invalid(e.to_string()))? {
            Event::Start(e) if e.name().as_ref() == "testcase" => current = Some(start_case(&e)),
            Event::Empty(e) if e.name().as_ref() == "testcase" => {
                finish(start_case(&e), &mut files);
            }
            Event::Start(e) | Event::Empty(e)
                if matches!(e.name().as_ref(), "failure" | "error") =>
            {
                if let Some(cur) = current.as_mut() {
                    cur.case.status = TestStatus::Failed;
                    cur.case.message = attr(&e, "message");
                    cur.text = Some(String::new());
                }
            }
            Event::Start(e) | Event::Empty(e) if e.name().as_ref() == "skipped" => {
                if let Some(cur) = current.as_mut() {
                    cur.case.status = TestStatus::Skipped;
                }
            }
            Event::Text(t) => {
                if let Some(buf) = current.as_mut().and_then(|c| c.text.as_mut()) {
                    buf.push_str(&t.xml10_content());
                }
            }
            Event::GeneralRef(r) => {
                if let Some(buf) = current.as_mut().and_then(|c| c.text.as_mut()) {
                    match r.resolve_char_ref().map_err(|e| invalid(e.to_string()))? {
                        Some(c) => buf.push(c),
                        None => buf.push_str(match &*r {
                            "lt" => "<",
                            "gt" => ">",
                            "amp" => "&",
                            "quot" => "\"",
                            "apos" => "'",
                            other => other,
                        }),
                    }
                }
            }
            Event::End(e) if matches!(e.name().as_ref(), "failure" | "error") => {
                if let Some(cur) = current.as_mut()
                    && let Some(text) = cur.text.take()
                    && !text.trim().is_empty()
                {
                    // Le texte complet (avec la pile d'appels) remplace le résumé de l'attribut.
                    cur.case.message = Some(text.trim().to_owned());
                }
            }
            Event::End(e) if e.name().as_ref() == "testcase" => {
                if let Some(cur) = current.take() {
                    finish(cur, &mut files);
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(TestReport::new(runner, files))
}

// ---------------------------------------------------------------------------------------------
// cargo test (texte)

/// Accumule la sortie de `cargo test` et en tire les résultats.
///
/// Les lignes `Running …` arrivent sur stderr et les résultats sur stdout : chaque bloc
/// `running N tests … test result:` de stdout est associé, dans l'ordre, à la N-ième cible de stderr.
#[derive(Debug, Default)]
pub struct CargoCollector {
    targets: Vec<String>,
    blocks: Vec<Vec<TestCase>>,
    in_block: bool,
    /// Sections `---- nom stdout ----` en cours de lecture.
    failure: Option<(String, Vec<String>)>,
    failures: Vec<(String, String)>,
}

impl CargoCollector {
    /// Au moins un bloc `running N tests` a été lu (même vide).
    pub fn has_results(&self) -> bool {
        !self.blocks.is_empty()
    }

    pub fn stderr_line(&mut self, line: &str) {
        let l = line.trim();
        if let Some(rest) = l.strip_prefix("Running ") {
            // « unittests src\lib.rs (target\debug\deps\…) » → « unittests src/lib.rs »
            let label = rest.split(" (").next().unwrap_or(rest).replace('\\', "/");
            self.targets.push(label);
        } else if let Some(rest) = l.strip_prefix("Doc-tests ") {
            self.targets.push(format!("doc-tests {rest}"));
        }
    }

    pub fn stdout_line(&mut self, line: &str) {
        let l = line.trim_end();
        if (l.starts_with("running ") && l.ends_with(" tests")) || l == "running 1 test" {
            self.in_block = true;
            self.blocks.push(Vec::new());
            return;
        }
        if l.starts_with("test result:") {
            self.close_failure();
            self.in_block = false;
            return;
        }
        if !self.in_block {
            return;
        }
        if let Some(name) = l
            .strip_prefix("---- ")
            .and_then(|r| r.strip_suffix(" stdout ----"))
        {
            self.close_failure();
            self.failure = Some((name.to_owned(), Vec::new()));
            return;
        }
        if self.failure.is_some() && (l == "failures:" || l == "successes:") {
            self.close_failure();
            return;
        }
        if let Some((_, lines)) = self.failure.as_mut() {
            lines.push(l.to_owned());
            return;
        }
        if let Some(rest) = l.strip_prefix("test ")
            && let Some((name, outcome)) = rest.rsplit_once(" ... ")
        {
            let status = match outcome.trim() {
                "ok" => TestStatus::Passed,
                "FAILED" => TestStatus::Failed,
                o if o.starts_with("ignored") => TestStatus::Skipped,
                _ => return,
            };
            if let Some(block) = self.blocks.last_mut() {
                block.push(TestCase {
                    name: name.trim().to_owned(),
                    status,
                    duration_ms: None,
                    message: None,
                    location: None,
                });
            }
        }
    }

    fn close_failure(&mut self) {
        if let Some((name, lines)) = self.failure.take() {
            let text = lines.join("\n").trim().to_owned();
            self.failures.push((name, text));
        }
    }

    pub fn finish(mut self, root: &Path) -> TestReport {
        self.close_failure();
        let mut files = Vec::new();
        for (i, mut tests) in self.blocks.into_iter().enumerate() {
            if tests.is_empty() {
                continue;
            }
            for t in &mut tests {
                if let Some((_, msg)) = self.failures.iter().find(|(n, _)| *n == t.name) {
                    t.location = locate(msg, root);
                    t.message = Some(msg.clone()).filter(|m| !m.is_empty());
                }
            }
            files.push(TestFile {
                path: self
                    .targets
                    .get(i)
                    .cloned()
                    .unwrap_or_else(|| format!("cible {}", i + 1)),
                tests,
            });
        }
        TestReport::new(TestRunner::Cargo, files)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/math.test.js"), "// test").unwrap();
        std::fs::write(dir.path().join("src/lib.rs"), "// lib").unwrap();
        dir
    }

    #[test]
    fn detecte_les_lanceurs() {
        let dir = tempfile::tempdir().unwrap();
        assert!(detect_runners(dir.path()).unwrap().is_empty());
        std::fs::write(
            dir.path().join("package.json"),
            r#"{"scripts":{"test":"bun test"},"devDependencies":{"vitest":"^3"}}"#,
        )
        .unwrap();
        std::fs::write(dir.path().join("bun.lock"), "{}").unwrap();
        std::fs::write(dir.path().join("Cargo.toml"), "[package]").unwrap();
        let found = detect_runners(dir.path()).unwrap();
        let runners: Vec<_> = found.iter().map(|t| t.runner).collect();
        assert_eq!(
            runners,
            [TestRunner::Vitest, TestRunner::Bun, TestRunner::Cargo]
        );
        assert_eq!(
            found[0].command,
            "bun x vitest run --reporter=default --reporter=json"
        );
        assert!(found[0].needs_install);
        assert!(!found[1].needs_install);
        assert_eq!(found[2].command, "cargo test --no-fail-fast");
    }

    #[test]
    fn commande_npm_passe_par_exec() {
        let cmd = test_command(
            TestRunner::Jest,
            Some(PackageManager::Npm),
            Path::new("/tmp/r.json"),
        );
        assert_eq!(cmd.args[..3], ["exec", "--", "jest"]);
        assert!(cmd.args.contains(&"--outputFile=/tmp/r.json".to_owned()));
        assert_eq!(cmd.display, "npm exec -- jest --json");
        assert_eq!(cmd.report, ReportSource::JestJson("/tmp/r.json".into()));
    }

    #[test]
    fn trouve_l_emplacement_dans_une_pile() {
        let dir = project();
        let root = dir.path();
        let abs = root.join("src").join("math.test.js");
        let msg = format!(
            "AssertionError: expected 2.5 to be 2\n    at {}:9:24\n    at file:///x/node_modules/a.js:1:1",
            abs.display()
        );
        assert_eq!(
            locate(&msg, root),
            Some(SourceLocation {
                path: "src/math.test.js".into(),
                line: 9,
                column: Some(24)
            })
        );
        // Relatif (bun, panique Rust), avec séparateurs Windows et deux-points final.
        assert_eq!(
            locate("thread 'x' panicked at src\\lib.rs:20:9:", root).map(|l| (l.path, l.line)),
            Some(("src/lib.rs".into(), 20))
        );
        // Fichier hors projet ou inexistant : ignoré.
        assert_eq!(
            locate("at /ailleurs/x.js:1:1 et src/absent.ts:3:1", root),
            None
        );
        assert_eq!(locate("at node_modules/x/y.js:3:1", root), None);
    }

    #[test]
    fn masque_les_lignes_de_pile_internes() {
        let msg = r"AssertionError: expected 2.5 to be 2
    at C:\p\src\math.test.js:9:24
    at file:///C:/p/node_modules/@vitest/runner/dist/chunk-hooks.js:155:11
    at new Promise (<anonymous>)
    at processTicksAndRejections (node:internal/process/task_queues:104:5)";
        assert_eq!(
            tidy_message(msg, Path::new(r"C:\p")),
            r"AssertionError: expected 2.5 to be 2
    at src\math.test.js:9:24"
        );
    }

    #[test]
    fn lit_un_rapport_jest_vitest() {
        let dir = project();
        let root = dir.path();
        let file = root.join("src").join("math.test.js").display().to_string();
        let raw = serde_json::json!({
            "numTotalTests": 3,
            "testResults": [{
                "name": file,
                "status": "failed",
                "message": "",
                "assertionResults": [
                    {"ancestorTitles": ["math"], "title": "additionne", "status": "passed", "duration": 1.8, "failureMessages": []},
                    {"ancestorTitles": ["math"], "title": "divise", "status": "failed", "duration": 8.0,
                     "failureMessages": [format!("AssertionError: expected 2.5 to be 2\n    at {file}:9:24")]},
                    {"ancestorTitles": ["math"], "title": "plus tard", "status": "pending", "failureMessages": []}
                ]
            }]
        })
        .to_string();
        let report = parse_jest_json(&raw, TestRunner::Vitest, root).unwrap();
        assert_eq!((report.passed, report.failed, report.skipped), (1, 1, 1));
        assert_eq!(report.files[0].path, "src/math.test.js");
        let failed = &report.files[0].tests[1];
        assert_eq!(failed.name, "math › divise");
        assert_eq!(failed.location.as_ref().map(|l| l.line), Some(9));
        assert!(
            failed
                .message
                .as_deref()
                .unwrap()
                .starts_with("AssertionError")
        );
    }

    #[test]
    fn fichier_qui_ne_charge_pas() {
        let dir = project();
        let raw = r#"{"testResults":[{"name":"src/x.test.js","status":"failed","message":"SyntaxError: Unexpected token","assertionResults":[]}]}"#;
        let report = parse_jest_json(raw, TestRunner::Jest, dir.path()).unwrap();
        assert_eq!(report.failed, 1);
        assert_eq!(report.files[0].tests[0].name, "(chargement du fichier)");
    }

    #[test]
    fn lit_un_rapport_junit_de_bun() {
        let dir = project();
        let raw = r#"<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3" failures="1" skipped="1">
  <testsuite name="src\math.test.js" file="src\math.test.js" tests="3">
    <testsuite name="math" file="src\math.test.js" line="4" tests="3">
      <testcase name="additionne" classname="math" time="0.003908" file="src\math.test.js" line="5" assertions="1" />
      <testcase name="divise" classname="math" time="0.25" file="src\math.test.js" line="8" assertions="1">
        <failure type="AssertionError" message="expect(received).toBe(expected)">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 2.5&#10;&#10;      at src/math.test.js:9:24&#10;</failure>
      </testcase>
      <testcase name="plus tard" classname="math" time="0" file="src\math.test.js" line="11" assertions="0">
        <skipped />
      </testcase>
    </testsuite>
  </testsuite>
</testsuites>"#;
        let report = parse_junit(raw, TestRunner::Bun, dir.path()).unwrap();
        assert_eq!((report.passed, report.failed, report.skipped), (1, 1, 1));
        assert_eq!(report.files.len(), 1);
        let tests = &report.files[0].tests;
        assert_eq!(report.files[0].path, "src/math.test.js");
        assert_eq!(tests[0].location.as_ref().map(|l| l.line), Some(5));
        assert_eq!(tests[1].name, "math › divise");
        assert_eq!(
            tests[1].location.as_ref().map(|l| (l.line, l.column)),
            Some((9, Some(24)))
        );
        assert!(
            tests[1]
                .message
                .as_deref()
                .unwrap()
                .contains("Received: 2.5")
        );
        assert!((tests[1].duration_ms.unwrap() - 250.0).abs() < 1e-6);
    }

    #[test]
    fn lit_la_sortie_de_cargo() {
        let dir = project();
        let mut c = CargoCollector::default();
        for l in [
            "   Compiling cargo-app v0.1.0 (C:\\x)",
            "     Running unittests src\\lib.rs (target\\debug\\deps\\cargo_app-3e9a.exe)",
            "     Running tests\\integration.rs (target\\debug\\deps\\integration-9a52.exe)",
            "   Doc-tests cargo_app",
        ] {
            c.stderr_line(l);
        }
        let out = "
running 3 tests
test tests::plus_tard ... ignored
test tests::additionne ... ok
test tests::divise ... FAILED

failures:

---- tests::divise stdout ----

thread 'tests::divise' (16828) panicked at src\\lib.rs:20:9:
assertion `left == right` failed
  left: 2
 right: 3
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    tests::divise

test result: FAILED. 1 passed; 1 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.03s


running 1 test
test integration_ok ... ok

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s


running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.02s
";
        for l in out.lines() {
            c.stdout_line(l);
        }
        let report = c.finish(dir.path());
        assert_eq!((report.passed, report.failed, report.skipped), (2, 1, 1));
        assert_eq!(report.files.len(), 2, "le bloc vide des doc-tests est omis");
        assert_eq!(report.files[0].path, "unittests src/lib.rs");
        assert_eq!(report.files[1].path, "tests/integration.rs");
        let failed = &report.files[0].tests[2];
        assert_eq!(failed.name, "tests::divise");
        assert_eq!(
            failed.location.as_ref().map(|l| (l.path.as_str(), l.line)),
            Some(("src/lib.rs", 20))
        );
        assert!(failed.message.as_deref().unwrap().contains("left: 2"));
    }
}
