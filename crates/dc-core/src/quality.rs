//! Qualité du code du projet ouvert : analyseurs déjà présents dans le projet, commandes à lancer
//! et lecture de leurs résultats dans un format machine.
//!
//! Aucune commande n'est exécutée ici (c'est le pont Tauri qui lance et surveille les processus).
//! Analyseurs reconnus :
//! - **ESLint** (dépendance `eslint` et fichier de configuration) : rapport JSON ;
//! - **TypeScript** (dépendance `typescript` et `tsconfig.json`) : `tsc --noEmit --pretty false`,
//!   une fois par configuration référencée quand `tsconfig.json` n'en liste que d'autres ;
//! - **Clippy** (`Cargo.toml`) : messages JSON de `cargo clippy`.
use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::detect::{self, PackageManager};
use crate::preview::PreviewLog;
use crate::testing::{SourceLocation, relative_path};
use crate::{CoreError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum QualityAnalyzer {
    Eslint,
    Typescript,
    Clippy,
}

impl QualityAnalyzer {
    pub fn label(self) -> &'static str {
        match self {
            QualityAnalyzer::Eslint => "ESLint",
            QualityAnalyzer::Typescript => "TypeScript",
            QualityAnalyzer::Clippy => "Clippy",
        }
    }

    fn needs_node_modules(self) -> bool {
        !matches!(self, QualityAnalyzer::Clippy)
    }
}

/// Analyseur disponible dans le dossier, avec la commande affichée.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QualityTarget {
    pub analyzer: QualityAnalyzer,
    pub label: String,
    /// Commande(s) affichée(s), séparées par « && » si l'analyseur en lance plusieurs.
    pub command: String,
    /// Dépendances absentes : `<gestionnaire> install` à lancer d'abord.
    pub needs_install: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum IssueSeverity {
    Error,
    Warning,
    Info,
}

/// Problème signalé par un analyseur.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QualityIssue {
    pub analyzer: QualityAnalyzer,
    pub severity: IssueSeverity,
    /// Règle ou code (`no-unused-vars`, `TS2322`, `clippy::needless_return`…).
    pub rule: Option<String>,
    pub message: String,
    /// Emplacement dans le projet, s'il est connu (absent pour une erreur de configuration).
    pub location: Option<SourceLocation>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QualityReport {
    /// Analyseurs qui ont produit un résultat.
    pub analyzers: Vec<QualityAnalyzer>,
    /// Problèmes, triés par fichier puis par ligne.
    pub issues: Vec<QualityIssue>,
    pub errors: u32,
    pub warnings: u32,
    pub infos: u32,
    /// Fichiers concernés par au moins un problème.
    pub files: u32,
    /// Analyseurs qui n'ont pas pu aller au bout (message lisible).
    pub failures: Vec<String>,
}

impl QualityReport {
    pub fn new(
        analyzers: Vec<QualityAnalyzer>,
        mut issues: Vec<QualityIssue>,
        failures: Vec<String>,
    ) -> Self {
        issues.sort_by(|a, b| {
            let key = |i: &QualityIssue| {
                i.location
                    .as_ref()
                    .map(|l| (l.path.clone(), l.line, l.column.unwrap_or(0)))
            };
            key(a).cmp(&key(b)).then(a.severity.cmp(&b.severity))
        });
        let count = |s| issues.iter().filter(|i| i.severity == s).count() as u32;
        let files = issues
            .iter()
            .filter_map(|i| i.location.as_ref().map(|l| l.path.as_str()))
            .collect::<HashSet<_>>()
            .len() as u32;
        QualityReport {
            errors: count(IssueSeverity::Error),
            warnings: count(IssueSeverity::Warning),
            infos: count(IssueSeverity::Info),
            files,
            analyzers,
            issues,
            failures,
        }
    }
}

/// Événements envoyés pendant une analyse.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export)]
pub enum QualityEvent {
    Log(PreviewLog),
    /// Début de l'analyseur suivant.
    Step {
        analyzer: QualityAnalyzer,
    },
    /// Fin de l'analyse. `report` absent si elle a été arrêtée.
    Finished {
        report: Option<QualityReport>,
        error: Option<String>,
        #[serde(rename = "durationMs")]
        duration_ms: f64,
    },
}

/// État courant, pour réafficher l'analyse après un rechargement du WebView.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QualityStatusSnapshot {
    pub running: bool,
    pub current: Option<QualityAnalyzer>,
    pub report: Option<QualityReport>,
    pub error: Option<String>,
    pub duration_ms: Option<f64>,
    pub logs: Vec<PreviewLog>,
}

/// Où lire les résultats d'une étape.
#[derive(Debug, Clone, PartialEq)]
pub enum StepOutput {
    /// Rapport écrit dans ce fichier.
    File(PathBuf),
    /// Sortie standard du processus.
    Stdout,
}

/// Commande d'une étape d'analyse.
#[derive(Debug, Clone, PartialEq)]
pub struct QualityStep {
    pub analyzer: QualityAnalyzer,
    pub program: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    pub output: StepOutput,
    /// Commande affichée (sans le chemin du rapport temporaire).
    pub display: String,
}

// ---------------------------------------------------------------------------------------------
// Détection

fn read_manifest(root: &Path) -> Result<Option<Value>> {
    let path = root.join("package.json");
    if !path.is_file() {
        return Ok(None);
    }
    let raw = std::fs::read_to_string(&path)?;
    serde_json::from_str(&raw)
        .map(Some)
        .map_err(|e| CoreError::Invalid(format!("package.json illisible : {e}")))
}

fn has_dep(manifest: &Value, name: &str) -> bool {
    ["dependencies", "devDependencies"]
        .iter()
        .any(|k| manifest.get(k).and_then(|d| d.get(name)).is_some())
}

const ESLINT_CONFIGS: &[&str] = &[
    "eslint.config.js",
    "eslint.config.mjs",
    "eslint.config.cjs",
    "eslint.config.ts",
    "eslint.config.mts",
    "eslint.config.cts",
    ".eslintrc",
    ".eslintrc.js",
    ".eslintrc.cjs",
    ".eslintrc.json",
    ".eslintrc.yml",
    ".eslintrc.yaml",
];

/// Analyseurs configurés à la racine du dossier.
pub fn detect_analyzers(root: &Path) -> Result<Vec<QualityTarget>> {
    let mut found = Vec::new();
    if let Some(manifest) = read_manifest(root)? {
        if has_dep(&manifest, "eslint") && ESLINT_CONFIGS.iter().any(|c| root.join(c).is_file()) {
            found.push(QualityAnalyzer::Eslint);
        }
        if has_dep(&manifest, "typescript") && root.join("tsconfig.json").is_file() {
            found.push(QualityAnalyzer::Typescript);
        }
    }
    if root.join("Cargo.toml").is_file() {
        found.push(QualityAnalyzer::Clippy);
    }
    let pm = detect::detect(root)?.package_manager;
    let node_modules = root.join("node_modules").is_dir();
    found
        .into_iter()
        .map(|analyzer| {
            let steps = analyzer_steps(analyzer, root, pm, Path::new("<rapport>"))?;
            Ok(QualityTarget {
                analyzer,
                label: analyzer.label().to_owned(),
                command: steps
                    .iter()
                    .map(|s| s.display.as_str())
                    .collect::<Vec<_>>()
                    .join(" && "),
                needs_install: analyzer.needs_node_modules() && !node_modules,
            })
        })
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Commandes

/// Binaire local du projet, lancé par son gestionnaire de paquets.
fn node_tool(pm: Option<PackageManager>, tool: Vec<String>) -> (String, Vec<String>) {
    let pm = pm.unwrap_or(PackageManager::Npm);
    let prefix: Vec<String> = match pm {
        PackageManager::Npm => vec!["exec".into(), "--".into()],
        PackageManager::Pnpm => vec!["exec".into()],
        PackageManager::Yarn => vec![],
        PackageManager::Bun => vec!["x".into()],
    };
    (
        pm.program().to_owned(),
        prefix.into_iter().chain(tool).collect(),
    )
}

fn base_env() -> Vec<(String, String)> {
    vec![
        ("CI".to_owned(), "1".to_owned()),
        ("FORCE_COLOR".to_owned(), "0".to_owned()),
        ("NO_COLOR".to_owned(), "1".to_owned()),
    ]
}

fn display(program: &str, args: &[String], hidden: &str) -> String {
    let shown: Vec<&str> = args
        .iter()
        .filter(|a| hidden.is_empty() || !a.contains(hidden))
        .map(String::as_str)
        .collect();
    format!("{} {}", program.trim_end_matches(".cmd"), shown.join(" "))
}

/// Étapes d'un analyseur. `report` : fichier temporaire du rapport ESLint.
pub fn analyzer_steps(
    analyzer: QualityAnalyzer,
    root: &Path,
    pm: Option<PackageManager>,
    report: &Path,
) -> Result<Vec<QualityStep>> {
    let report_arg = report.display().to_string();
    let step = |program: String, args: Vec<String>, env, output, hidden: &str| QualityStep {
        analyzer,
        display: display(&program, &args, hidden),
        program,
        args,
        env,
        output,
    };
    Ok(match analyzer {
        QualityAnalyzer::Eslint => {
            let (program, args) = node_tool(
                pm,
                vec![
                    "eslint".into(),
                    ".".into(),
                    "--format".into(),
                    "json".into(),
                    "--output-file".into(),
                    report_arg.clone(),
                ],
            );
            vec![step(
                program,
                args,
                base_env(),
                StepOutput::File(report.to_path_buf()),
                &report_arg,
            )]
        }
        QualityAnalyzer::Typescript => typescript_projects(root)?
            .into_iter()
            .map(|project| {
                let mut tool: Vec<String> = vec![
                    "tsc".into(),
                    "--noEmit".into(),
                    "--pretty".into(),
                    "false".into(),
                ];
                if let Some(p) = project {
                    tool.extend(["-p".into(), p]);
                }
                let (program, args) = node_tool(pm, tool);
                step(program, args, base_env(), StepOutput::Stdout, "")
            })
            .collect(),
        QualityAnalyzer::Clippy => {
            let mut env = base_env();
            env.push(("CARGO_TERM_COLOR".into(), "never".into()));
            vec![step(
                "cargo".into(),
                vec![
                    "clippy".into(),
                    "--all-targets".into(),
                    "--message-format=json".into(),
                ],
                env,
                StepOutput::Stdout,
                "",
            )]
        }
    })
}

/// Configurations TypeScript à vérifier : `None` pour `tsconfig.json` lui-même, ou ses références
/// quand il ne contient que des références (gabarits Vite : `files: []` + `references`).
fn typescript_projects(root: &Path) -> Result<Vec<Option<String>>> {
    let Ok(raw) = std::fs::read_to_string(root.join("tsconfig.json")) else {
        return Ok(vec![None]);
    };
    let Ok(config) = serde_json::from_str::<Value>(&strip_jsonc(&raw)) else {
        return Ok(vec![None]);
    };
    let only_references = config
        .get("files")
        .and_then(Value::as_array)
        .is_some_and(|f| f.is_empty())
        && config.get("include").is_none();
    let references: Vec<String> = config
        .get("references")
        .and_then(Value::as_array)
        .map(|refs| {
            refs.iter()
                .filter_map(|r| r.get("path").and_then(Value::as_str))
                .map(|p| {
                    let p = p.trim_start_matches("./");
                    if p.ends_with(".json") {
                        p.to_owned()
                    } else {
                        format!("{}/tsconfig.json", p.trim_end_matches('/'))
                    }
                })
                .filter(|p| root.join(p).is_file())
                .collect()
        })
        .unwrap_or_default();
    if only_references && !references.is_empty() {
        Ok(references.into_iter().map(Some).collect())
    } else {
        Ok(vec![None])
    }
}

/// Retire les commentaires et virgules finales d'un JSON « avec commentaires » (tsconfig).
pub fn strip_jsonc(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    let mut in_string = false;
    while let Some(c) = chars.next() {
        if in_string {
            out.push(c);
            if c == '\\' {
                if let Some(n) = chars.next() {
                    out.push(n);
                }
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match (c, chars.peek()) {
            ('"', _) => {
                in_string = true;
                out.push(c);
            }
            ('/', Some('/')) => {
                for n in chars.by_ref() {
                    if n == '\n' {
                        out.push('\n');
                        break;
                    }
                }
            }
            ('/', Some('*')) => {
                chars.next();
                let mut prev = '\0';
                for n in chars.by_ref() {
                    if prev == '*' && n == '/' {
                        break;
                    }
                    prev = n;
                }
            }
            _ => out.push(c),
        }
    }
    // Virgules finales : `,` suivie (après espaces) de `}` ou `]`, hors chaînes.
    let mut cleaned = String::with_capacity(out.len());
    let chars: Vec<char> = out.chars().collect();
    let mut in_string = false;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if in_string {
            cleaned.push(c);
            if c == '\\' && i + 1 < chars.len() {
                cleaned.push(chars[i + 1]);
                i += 1;
            } else if c == '"' {
                in_string = false;
            }
        } else if c == '"' {
            in_string = true;
            cleaned.push(c);
        } else if c == ',' {
            let next = chars[i + 1..].iter().find(|n| !n.is_whitespace());
            if !matches!(next, Some('}') | Some(']')) {
                cleaned.push(c);
            }
        } else {
            cleaned.push(c);
        }
        i += 1;
    }
    cleaned
}

// ---------------------------------------------------------------------------------------------
// Lecture des résultats

/// Emplacement relatif au projet ; `None` si le fichier n'est pas dans le dossier ouvert.
fn location(path: &str, line: u32, column: Option<u32>, root: &Path) -> Option<SourceLocation> {
    let rel = relative_path(path, root)?;
    (line > 0 && root.join(&rel).is_file()).then_some(SourceLocation {
        path: rel,
        line,
        column,
    })
}

/// Rapport JSON d'ESLint (`--format json`).
pub fn parse_eslint(raw: &str, root: &Path) -> Result<Vec<QualityIssue>> {
    let files: Vec<Value> = serde_json::from_str(raw)
        .map_err(|e| CoreError::Invalid(format!("rapport ESLint illisible : {e}")))?;
    let mut issues = Vec::new();
    for file in files {
        let path = file.get("filePath").and_then(Value::as_str).unwrap_or("");
        for m in file
            .get("messages")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let line = m.get("line").and_then(Value::as_u64).unwrap_or(0) as u32;
            let column = m.get("column").and_then(Value::as_u64).map(|c| c as u32);
            issues.push(QualityIssue {
                analyzer: QualityAnalyzer::Eslint,
                severity: match m.get("severity").and_then(Value::as_u64) {
                    Some(2) => IssueSeverity::Error,
                    Some(1) => IssueSeverity::Warning,
                    _ => IssueSeverity::Info,
                },
                rule: m.get("ruleId").and_then(Value::as_str).map(str::to_owned),
                message: m
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_owned(),
                location: location(path, line.max(1), column, root),
            });
        }
    }
    Ok(issues)
}

/// Sortie de `tsc --pretty false` : `fichier(ligne,colonne): error TS1234: message`,
/// les lignes indentées qui suivent complètent le message.
pub fn parse_tsc(output: &str, root: &Path) -> Vec<QualityIssue> {
    let mut issues: Vec<QualityIssue> = Vec::new();
    for line in output.lines() {
        if line.starts_with(' ') || line.starts_with('\t') {
            if let Some(last) = issues.last_mut() {
                last.message.push('\n');
                last.message.push_str(line.trim_end());
            }
            continue;
        }
        if let Some(issue) = tsc_line(line, root) {
            issues.push(issue);
        }
    }
    issues
}

fn tsc_line(line: &str, root: &Path) -> Option<QualityIssue> {
    // Partie « error TS1234: message » (avec ou sans emplacement devant).
    let (head, rest) = ["error", "warning", "message"].iter().find_map(|kind| {
        let marker = format!("{kind} TS");
        let at = if line.starts_with(&marker) {
            0
        } else {
            line.find(&format!(": {marker}"))? + 2
        };
        Some((&line[..at], (*kind, &line[at + kind.len() + 1..])))
    })?;
    let (kind, rest) = rest;
    let (code, message) = rest.split_once(": ")?;
    if !code.starts_with("TS") || !code[2..].chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let location = head
        .trim_end_matches(": ")
        .strip_suffix(')')
        .and_then(|h| h.rsplit_once('('))
        .and_then(|(path, pos)| {
            let (l, c) = pos.split_once(',')?;
            location(path, l.parse().ok()?, c.parse().ok(), root)
        });
    Some(QualityIssue {
        analyzer: QualityAnalyzer::Typescript,
        severity: match kind {
            "error" => IssueSeverity::Error,
            "warning" => IssueSeverity::Warning,
            _ => IssueSeverity::Info,
        },
        rule: Some(code.to_owned()),
        message: message.trim().to_owned(),
        location,
    })
}

/// Messages JSON de `cargo clippy --message-format=json` (une ligne par message).
pub fn parse_clippy(output: &str, root: &Path) -> Vec<QualityIssue> {
    let mut seen = HashSet::new();
    let mut issues = Vec::new();
    for line in output.lines() {
        let Ok(doc) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        if doc.get("reason").and_then(Value::as_str) != Some("compiler-message") {
            continue;
        }
        let Some(msg) = doc.get("message") else {
            continue;
        };
        let text = msg.get("message").and_then(Value::as_str).unwrap_or("");
        let severity = match msg.get("level").and_then(Value::as_str) {
            Some(l) if l.starts_with("error") => IssueSeverity::Error,
            Some("warning") => IssueSeverity::Warning,
            _ => IssueSeverity::Info,
        };
        let span = msg.get("spans").and_then(Value::as_array).and_then(|s| {
            s.iter()
                .find(|sp| sp.get("is_primary").and_then(Value::as_bool) == Some(true))
        });
        // Récapitulatifs sans emplacement (« aborting due to… », « N warnings emitted »).
        if span.is_none()
            && (severity != IssueSeverity::Error
                || text.starts_with("aborting due to")
                || text.starts_with("could not compile"))
        {
            continue;
        }
        let location = span.and_then(|sp| {
            location(
                sp.get("file_name")?.as_str()?,
                sp.get("line_start")?.as_u64()? as u32,
                sp.get("column_start")
                    .and_then(Value::as_u64)
                    .map(|c| c as u32),
                root,
            )
        });
        let rule = msg
            .pointer("/code/code")
            .and_then(Value::as_str)
            .map(str::to_owned);
        // Même message pour la bibliothèque et ses tests (`--all-targets`) : une seule fois.
        let key = (
            location
                .as_ref()
                .map(|l| (l.path.clone(), l.line, l.column)),
            text.to_owned(),
        );
        if !seen.insert(key) {
            continue;
        }
        issues.push(QualityIssue {
            analyzer: QualityAnalyzer::Clippy,
            severity,
            rule,
            message: text.trim().to_owned(),
            location,
        });
    }
    issues
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, content) in files {
            let p = dir.path().join(path);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, content).unwrap();
        }
        dir
    }

    #[test]
    fn detects_configured_analyzers_only() {
        let dir = project(&[
            (
                "package.json",
                r#"{"devDependencies":{"eslint":"9","typescript":"5"}}"#,
            ),
            ("tsconfig.json", "{}"),
        ]);
        // ESLint sans fichier de configuration : ignoré.
        let found: Vec<_> = detect_analyzers(dir.path())
            .unwrap()
            .into_iter()
            .map(|t| t.analyzer)
            .collect();
        assert_eq!(found, vec![QualityAnalyzer::Typescript]);

        std::fs::write(dir.path().join("eslint.config.js"), "export default []").unwrap();
        std::fs::write(dir.path().join("Cargo.toml"), "[package]").unwrap();
        let targets = detect_analyzers(dir.path()).unwrap();
        let found: Vec<_> = targets.iter().map(|t| t.analyzer).collect();
        assert_eq!(
            found,
            vec![
                QualityAnalyzer::Eslint,
                QualityAnalyzer::Typescript,
                QualityAnalyzer::Clippy
            ]
        );
        assert!(targets[0].needs_install, "pas de node_modules");
        assert!(!targets[2].needs_install);
        assert!(!targets[0].command.contains("<rapport>"));
    }

    #[test]
    fn typescript_follows_solution_style_references() {
        let dir = project(&[
            (
                "tsconfig.json",
                "{\n  // gabarit Vite\n  \"files\": [],\n  \"references\": [\n    { \"path\": \"./tsconfig.app.json\" },\n    { \"path\": \"./tsconfig.node.json\" }, /* fin */\n  ],\n}\n",
            ),
            ("tsconfig.app.json", "{}"),
            ("tsconfig.node.json", "{}"),
        ]);
        let steps = analyzer_steps(
            QualityAnalyzer::Typescript,
            dir.path(),
            Some(PackageManager::Bun),
            Path::new("r"),
        )
        .unwrap();
        assert_eq!(steps.len(), 2);
        assert_eq!(
            steps[0].display,
            "bun x tsc --noEmit --pretty false -p tsconfig.app.json"
        );
        assert_eq!(steps[1].args.last().unwrap(), "tsconfig.node.json");

        std::fs::write(dir.path().join("tsconfig.json"), r#"{"include":["src"]}"#).unwrap();
        let steps = analyzer_steps(
            QualityAnalyzer::Typescript,
            dir.path(),
            Some(PackageManager::Bun),
            Path::new("r"),
        )
        .unwrap();
        assert_eq!(steps.len(), 1);
        assert!(!steps[0].args.contains(&"-p".to_owned()));
    }

    #[test]
    fn strip_jsonc_keeps_strings_intact() {
        let raw = "{ \"a\": \"http://x/*y*/\", // c\n \"b\": [1, 2,], }";
        let v: Value = serde_json::from_str(&strip_jsonc(raw)).unwrap();
        assert_eq!(v["a"], "http://x/*y*/");
        assert_eq!(v["b"], serde_json::json!([1, 2]));
    }

    #[test]
    fn parses_eslint_report() {
        let dir = project(&[("src/a.js", "x")]);
        let file = dir.path().join("src").join("a.js");
        let raw = serde_json::json!([{
            "filePath": file.display().to_string(),
            "messages": [
                { "ruleId": "no-unused-vars", "severity": 2, "message": "'x' is defined but never used.", "line": 3, "column": 7 },
                { "ruleId": null, "severity": 1, "message": "File ignored", "line": 0 }
            ]
        }])
        .to_string();
        let issues = parse_eslint(&raw, dir.path()).unwrap();
        assert_eq!(issues.len(), 2);
        assert_eq!(issues[0].severity, IssueSeverity::Error);
        assert_eq!(issues[0].rule.as_deref(), Some("no-unused-vars"));
        let loc = issues[0].location.as_ref().unwrap();
        assert_eq!(
            (loc.path.as_str(), loc.line, loc.column),
            ("src/a.js", 3, Some(7))
        );
        assert_eq!(issues[1].severity, IssueSeverity::Warning);
    }

    #[test]
    fn parses_tsc_output() {
        let dir = project(&[("src/App.tsx", "x")]);
        let out = "src/App.tsx(12,7): error TS2322: Type 'string' is not assignable to type 'number'.\n  Details on the next line.\nerror TS5083: Cannot read file 'tsconfig.base.json'.\n";
        let issues = parse_tsc(out, dir.path());
        assert_eq!(issues.len(), 2);
        assert_eq!(issues[0].rule.as_deref(), Some("TS2322"));
        assert!(issues[0].message.ends_with("Details on the next line."));
        let loc = issues[0].location.as_ref().unwrap();
        assert_eq!(
            (loc.path.as_str(), loc.line, loc.column),
            ("src/App.tsx", 12, Some(7))
        );
        assert_eq!(issues[1].location, None);
        assert_eq!(issues[1].severity, IssueSeverity::Error);
    }

    #[test]
    fn parses_clippy_messages_once() {
        let dir = project(&[("src/lib.rs", "x")]);
        let warning = serde_json::json!({
            "reason": "compiler-message",
            "message": {
                "message": "unneeded `return` statement",
                "level": "warning",
                "code": { "code": "clippy::needless_return" },
                "spans": [{ "file_name": "src/lib.rs", "line_start": 4, "column_start": 5, "is_primary": true }]
            }
        })
        .to_string();
        let summary = serde_json::json!({
            "reason": "compiler-message",
            "message": { "message": "1 warning emitted", "level": "warning", "code": null, "spans": [] }
        })
        .to_string();
        let artifact = r#"{"reason":"compiler-artifact"}"#;
        let out = format!("{warning}\n{artifact}\n{warning}\n{summary}\nnot json\n");
        let issues = parse_clippy(&out, dir.path());
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].rule.as_deref(), Some("clippy::needless_return"));
        assert_eq!(issues[0].location.as_ref().unwrap().line, 4);
    }

    #[test]
    fn report_counts_and_sorts() {
        let loc = |p: &str, l| {
            Some(SourceLocation {
                path: p.into(),
                line: l,
                column: None,
            })
        };
        let issue = |sev, location| QualityIssue {
            analyzer: QualityAnalyzer::Eslint,
            severity: sev,
            rule: None,
            message: "m".into(),
            location,
        };
        let report = QualityReport::new(
            vec![QualityAnalyzer::Eslint],
            vec![
                issue(IssueSeverity::Warning, loc("b.js", 1)),
                issue(IssueSeverity::Error, loc("a.js", 9)),
                issue(IssueSeverity::Error, loc("a.js", 2)),
            ],
            vec![],
        );
        assert_eq!((report.errors, report.warnings, report.files), (2, 1, 2));
        assert_eq!(report.issues[0].location.as_ref().unwrap().line, 2);
        assert_eq!(report.issues[2].location.as_ref().unwrap().path, "b.js");
    }
}
