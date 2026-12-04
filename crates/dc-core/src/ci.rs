//! CI/CD : exécutions GitHub Actions du dépôt ouvert et workflow proposé pour le projet.
//!
//! Le dépôt est trouvé grâce au remote `origin` (github.com uniquement). L'API GitHub est lue sans
//! jeton pour un dépôt public (60 requêtes par heure) ; un jeton (rangé dans le trousseau du
//! système, jamais renvoyé au WebView) est nécessaire pour un dépôt privé, pour relancer des jobs
//! et pour lire les journaux.
use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use crate::ai::keys;
use crate::detect::{self, PackageManager};
use crate::quality::{self, QualityAnalyzer};
use crate::{CoreError, Result, git};

/// Compte du trousseau qui garde le jeton GitHub de la CI.
const TOKEN_ACCOUNT: &str = "ci:github";
const API: &str = "https://api.github.com";

fn ci_error(code: &'static str, message: impl Into<String>) -> CoreError {
    CoreError::Ci(code, message.into())
}

// ---------------------------------------------------------------------------------------------
// Dépôt

/// Dépôt GitHub du dossier ouvert.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct CiRepo {
    pub owner: String,
    pub name: String,
    /// Page du dépôt sur GitHub.
    pub url: String,
}

/// État de la CI pour le dossier ouvert.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CiInfo {
    /// `None` : pas de remote `origin` sur github.com.
    pub repo: Option<CiRepo>,
    /// Un jeton GitHub est enregistré dans le trousseau.
    pub has_token: bool,
    /// Adresse du remote `origin` quand il n'est pas sur GitHub (pour l'expliquer).
    pub other_remote: Option<String>,
}

/// `owner/nom` d'une adresse de remote GitHub (https, ssh ou `git@github.com:`).
pub fn parse_github_remote(url: &str) -> Option<CiRepo> {
    let url = url.trim();
    let path = url
        .strip_prefix("https://github.com/")
        .or_else(|| url.strip_prefix("http://github.com/"))
        .or_else(|| url.strip_prefix("git@github.com:"))
        .or_else(|| url.strip_prefix("ssh://git@github.com/"))
        .or_else(|| {
            // https://utilisateur@github.com/…
            let rest = url.strip_prefix("https://")?;
            rest.split_once("@github.com/").map(|(_, p)| p)
        })?;
    let path = path.trim_end_matches('/').trim_end_matches(".git");
    let (owner, name) = path.split_once('/')?;
    let valid = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    (valid(owner) && valid(name)).then(|| CiRepo {
        url: format!("https://github.com/{owner}/{name}"),
        owner: owner.to_owned(),
        name: name.to_owned(),
    })
}

/// Dépôt GitHub (remote `origin`) et présence d'un jeton.
pub fn info(root: &Path) -> Result<CiInfo> {
    let remote = git::git(root, &["remote", "get-url", "origin"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
        .filter(|u| !u.is_empty());
    let repo = remote.as_deref().and_then(parse_github_remote);
    Ok(CiInfo {
        other_remote: if repo.is_none() { remote } else { None },
        repo,
        has_token: keys::get_token(TOKEN_ACCOUNT)?.is_some(),
    })
}

/// Enregistre (ou efface, si vide) le jeton GitHub.
pub fn set_token(token: &str) -> Result<()> {
    keys::set_token(TOKEN_ACCOUNT, token)
}

// ---------------------------------------------------------------------------------------------
// API GitHub Actions

/// Exécution d'un workflow.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CiRun {
    #[ts(type = "number")]
    pub id: u64,
    /// Nom du workflow.
    pub workflow: String,
    /// Titre (message du commit, titre de la PR…).
    pub title: String,
    pub branch: Option<String>,
    pub event: String,
    /// `queued`, `in_progress`, `completed`…
    pub status: String,
    /// `success`, `failure`, `cancelled`… (si terminé).
    pub conclusion: Option<String>,
    #[ts(type = "number")]
    pub number: u64,
    /// 7 premiers caractères du commit.
    pub commit: String,
    pub actor: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CiStep {
    #[ts(type = "number")]
    pub number: u64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CiJob {
    #[ts(type = "number")]
    pub id: u64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
    pub url: String,
    pub steps: Vec<CiStep>,
}

/// Exécutions récentes et état du quota de l'API.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CiRuns {
    pub runs: Vec<CiRun>,
    /// Requêtes restantes dans l'heure (en-tête `x-ratelimit-remaining`).
    pub rate_remaining: Option<u32>,
    pub authenticated: bool,
}

fn http() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .user_agent(concat!("DesignCode/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| ci_error("ci.http", e.to_string()))
}

fn token() -> Option<String> {
    keys::get_token(TOKEN_ACCOUNT).ok().flatten()
}

async fn send(req: reqwest::RequestBuilder) -> Result<reqwest::Response> {
    let token = token();
    let mut req = req
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(t) = &token {
        req = req.bearer_auth(t);
    }
    let res = req.send().await.map_err(|e| {
        ci_error(
            "ci.offline",
            format!("GitHub injoignable ({e}). Vérifiez la connexion."),
        )
    })?;
    let status = res.status();
    if status.is_success() {
        return Ok(res);
    }
    let remaining = res
        .headers()
        .get("x-ratelimit-remaining")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u32>().ok());
    Err(match status.as_u16() {
        401 => ci_error(
            "ci.unauthorized",
            "Jeton GitHub refusé (expiré ou révoqué) : enregistrez-en un nouveau.",
        ),
        403 | 429 if remaining == Some(0) => ci_error(
            "ci.rate_limited",
            if token.is_some() {
                "Limite de l'API GitHub atteinte : réessayez dans quelques minutes."
            } else {
                "Limite de l'API GitHub atteinte (60 requêtes par heure sans jeton) : ajoutez un jeton GitHub."
            },
        ),
        403 => ci_error(
            "ci.forbidden",
            "Action refusée par GitHub : le jeton doit avoir l'accès « Actions » (lecture et écriture) sur ce dépôt.",
        ),
        404 => ci_error(
            "ci.not_found",
            if token.is_some() {
                "Dépôt ou exécution introuvable pour ce jeton."
            } else {
                "Dépôt introuvable : s'il est privé, ajoutez un jeton GitHub."
            },
        ),
        code => ci_error("ci.http", format!("GitHub a répondu {code}.")),
    })
}

async fn read_json(res: reqwest::Response) -> Result<Value> {
    let text = res
        .text()
        .await
        .map_err(|e| ci_error("ci.http", e.to_string()))?;
    serde_json::from_str(&text)
        .map_err(|e| ci_error("ci.http", format!("réponse de GitHub illisible : {e}")))
}

/// Encodage d'un paramètre d'URL (noms de branche : `feat/x` → `feat%2Fx`).
fn encode(value: &str) -> String {
    value
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn s(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or("").to_owned()
}

fn opt(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn num(v: &Value, key: &str) -> u64 {
    v.get(key).and_then(Value::as_u64).unwrap_or(0)
}

/// Lit la réponse `GET /repos/{o}/{r}/actions/runs`.
pub fn parse_runs(doc: &Value) -> Vec<CiRun> {
    doc.get("workflow_runs")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|r| CiRun {
            id: num(r, "id"),
            workflow: s(r, "name"),
            title: s(r, "display_title"),
            branch: opt(r, "head_branch"),
            event: s(r, "event"),
            status: s(r, "status"),
            conclusion: opt(r, "conclusion"),
            number: num(r, "run_number"),
            commit: s(r, "head_sha").chars().take(7).collect(),
            actor: r
                .pointer("/actor/login")
                .and_then(Value::as_str)
                .map(str::to_owned),
            created_at: s(r, "created_at"),
            updated_at: s(r, "updated_at"),
            url: s(r, "html_url"),
        })
        .collect()
}

/// Lit la réponse `GET /repos/{o}/{r}/actions/runs/{id}/jobs`.
pub fn parse_jobs(doc: &Value) -> Vec<CiJob> {
    doc.get("jobs")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|j| CiJob {
            id: num(j, "id"),
            name: s(j, "name"),
            status: s(j, "status"),
            conclusion: opt(j, "conclusion"),
            started_at: opt(j, "started_at"),
            completed_at: opt(j, "completed_at"),
            url: s(j, "html_url"),
            steps: j
                .get("steps")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .map(|st| CiStep {
                    number: num(st, "number"),
                    name: s(st, "name"),
                    status: s(st, "status"),
                    conclusion: opt(st, "conclusion"),
                })
                .collect(),
        })
        .collect()
}

/// 20 dernières exécutions (toutes branches, ou celle donnée).
pub async fn runs(repo: &CiRepo, branch: Option<&str>) -> Result<CiRuns> {
    let mut url = format!(
        "{API}/repos/{}/{}/actions/runs?per_page=20",
        repo.owner, repo.name
    );
    if let Some(b) = branch {
        url.push_str("&branch=");
        url.push_str(&encode(b));
    }
    let req = http()?.get(url);
    let authenticated = token().is_some();
    let res = send(req).await?;
    let rate_remaining = res
        .headers()
        .get("x-ratelimit-remaining")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok());
    let doc = read_json(res).await?;
    Ok(CiRuns {
        runs: parse_runs(&doc),
        rate_remaining,
        authenticated,
    })
}

/// Jobs et étapes d'une exécution.
pub async fn jobs(repo: &CiRepo, run_id: u64) -> Result<Vec<CiJob>> {
    let req = http()?.get(format!(
        "{API}/repos/{}/{}/actions/runs/{run_id}/jobs",
        repo.owner, repo.name
    ));
    let doc = read_json(send(req).await?).await?;
    Ok(parse_jobs(&doc))
}

/// Relance les jobs en échec d'une exécution (jeton avec l'accès « Actions » en écriture).
pub async fn rerun_failed(repo: &CiRepo, run_id: u64) -> Result<()> {
    if token().is_none() {
        return Err(ci_error(
            "ci.no_token",
            "Relancer des jobs demande un jeton GitHub.",
        ));
    }
    let req = http()?.post(format!(
        "{API}/repos/{}/{}/actions/runs/{run_id}/rerun-failed-jobs",
        repo.owner, repo.name
    ));
    send(req).await.map(|_| ())
}

/// Fin du journal d'un job (au plus `max` caractères).
pub async fn job_log(repo: &CiRepo, job_id: u64, max: usize) -> Result<String> {
    if token().is_none() {
        return Err(ci_error(
            "ci.no_token",
            "GitHub ne donne les journaux qu'avec un jeton : ajoutez-en un.",
        ));
    }
    let req = http()?.get(format!(
        "{API}/repos/{}/{}/actions/jobs/{job_id}/logs",
        repo.owner, repo.name
    ));
    let text = send(req)
        .await?
        .text()
        .await
        .map_err(|e| ci_error("ci.http", e.to_string()))?;
    Ok(tidy_log(&text, max))
}

/// Retire l'horodatage de début de ligne des journaux GitHub et garde la fin.
pub fn tidy_log(text: &str, max: usize) -> String {
    let lines: Vec<&str> = text
        .lines()
        .map(|l| {
            // 2026-12-04T18:07:08.1234567Z message
            match l.split_once(' ') {
                Some((ts, rest)) if ts.len() >= 20 && ts.ends_with('Z') && ts.contains('T') => rest,
                _ => l,
            }
        })
        .collect();
    let joined = lines.join("\n");
    if joined.chars().count() <= max {
        return joined;
    }
    let skip = joined.chars().count() - max;
    let tail: String = joined.chars().skip(skip).collect();
    format!("… (début du journal coupé)\n{tail}")
}

// ---------------------------------------------------------------------------------------------
// Workflow proposé

/// Workflow GitHub Actions proposé pour le projet.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GeneratedWorkflow {
    /// Chemin relatif (`.github/workflows/…`).
    pub path: String,
    pub content: String,
    /// Contenu actuel si le fichier existe déjà (il serait remplacé).
    pub existing: Option<String>,
    /// Ce que fait le workflow, une ligne par étape.
    pub summary: Vec<String>,
}

/// Script `npm init` par défaut : ne lance aucun test.
const NPM_DEFAULT_TEST: &str = "echo \"Error: no test specified\" && exit 1";

struct NodeSetup {
    steps: Vec<String>,
    install: String,
    run: fn(&str) -> String,
    exec: &'static str,
}

fn node_setup(root: &Path, pm: PackageManager) -> NodeSetup {
    let setup_node = |cache: &str| {
        format!(
            "      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n          cache: {cache}\n"
        )
    };
    match pm {
        PackageManager::Bun => NodeSetup {
            steps: vec!["      - uses: oven-sh/setup-bun@v2\n".into()],
            install: if root.join("bun.lock").is_file() || root.join("bun.lockb").is_file() {
                "bun install --frozen-lockfile".into()
            } else {
                "bun install".into()
            },
            run: |s| format!("bun run {s}"),
            exec: "bun x",
        },
        PackageManager::Pnpm => NodeSetup {
            steps: vec![
                "      - uses: pnpm/action-setup@v4\n".into(),
                setup_node("pnpm"),
            ],
            install: "pnpm install --frozen-lockfile".into(),
            run: |s| format!("pnpm run {s}"),
            exec: "pnpm exec",
        },
        PackageManager::Yarn => NodeSetup {
            steps: vec![setup_node("yarn")],
            install: if root.join(".yarnrc.yml").is_file() {
                "yarn install --immutable".into()
            } else {
                "yarn install --frozen-lockfile".into()
            },
            run: |s| format!("yarn {s}"),
            exec: "yarn",
        },
        PackageManager::Npm => NodeSetup {
            steps: vec![setup_node("npm")],
            install: if root.join("package-lock.json").is_file() {
                "npm ci".into()
            } else {
                "npm install".into()
            },
            run: |s| format!("npm run {s}"),
            exec: "npx",
        },
    }
}

fn run_step(name: &str, command: &str) -> String {
    format!("      - name: {name}\n        run: {command}\n")
}

/// Branche par défaut du dépôt (`origin/HEAD`), sinon `main`.
fn default_branch(root: &Path) -> String {
    git::git(
        root,
        &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
    )
    .ok()
    .filter(|o| o.status.success())
    .and_then(|o| {
        String::from_utf8_lossy(&o.stdout)
            .trim()
            .strip_prefix("origin/")
            .map(str::to_owned)
    })
    .filter(|b| !b.is_empty())
    .or_else(|| {
        // Sans `origin/HEAD` : branche locale main ou master, sinon la branche courante.
        ["main", "master"]
            .into_iter()
            .find(|b| {
                git::git(
                    root,
                    &[
                        "rev-parse",
                        "--verify",
                        "--quiet",
                        &format!("refs/heads/{b}"),
                    ],
                )
                .is_ok_and(|o| o.status.success())
            })
            .map(str::to_owned)
    })
    .or_else(|| {
        git::git(root, &["branch", "--show-current"])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
            .filter(|b| !b.is_empty())
    })
    .unwrap_or_else(|| "main".to_owned())
}

/// Workflow adapté au projet : installation, lint, types, tests et build (Node), clippy et
/// tests (Rust). Rien n'est écrit ici : l'interface montre le diff et attend l'accord.
pub fn generate_workflow(root: &Path) -> Result<GeneratedWorkflow> {
    let branch = default_branch(root);
    generate_workflow_for(root, &branch)
}

fn generate_workflow_for(root: &Path, branch: &str) -> Result<GeneratedWorkflow> {
    let analyzers: Vec<QualityAnalyzer> = quality::detect_analyzers(root)?
        .into_iter()
        .map(|t| t.analyzer)
        .collect();
    let mut jobs = String::new();
    let mut summary = Vec::new();

    let manifest_path = root.join("package.json");
    if manifest_path.is_file() {
        let raw = std::fs::read_to_string(&manifest_path)?;
        let manifest: Value = serde_json::from_str(&raw)
            .map_err(|e| CoreError::Invalid(format!("package.json illisible : {e}")))?;
        let script = |name: &str| {
            manifest
                .pointer(&format!("/scripts/{name}"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
        };
        let pm = detect::detect(root)?
            .package_manager
            .unwrap_or(PackageManager::Npm);
        let setup = node_setup(root, pm);
        let mut steps = String::from("      - uses: actions/checkout@v4\n");
        steps.extend(setup.steps.iter().cloned());
        steps.push_str(&run_step("Installer les dépendances", &setup.install));
        summary.push(format!("Installer les dépendances ({})", setup.install));

        if script("lint").is_some() {
            steps.push_str(&run_step("Lint", &(setup.run)("lint")));
            summary.push(format!("Lint ({})", (setup.run)("lint")));
        } else if analyzers.contains(&QualityAnalyzer::Eslint) {
            let cmd = format!("{} eslint .", setup.exec);
            steps.push_str(&run_step("Lint", &cmd));
            summary.push(format!("Lint ({cmd})"));
        }
        if let Some(name) = ["typecheck", "type-check", "check-types"]
            .into_iter()
            .find(|n| script(n).is_some())
        {
            let cmd = (setup.run)(name);
            steps.push_str(&run_step("Vérifier les types", &cmd));
            summary.push(format!("Vérifier les types ({cmd})"));
        } else if analyzers.contains(&QualityAnalyzer::Typescript) {
            for step in
                quality::analyzer_steps(QualityAnalyzer::Typescript, root, Some(pm), Path::new(""))?
            {
                // `bun x tsc --noEmit --pretty false -p …` → `bun x tsc --noEmit -p …`
                let tsc = step
                    .args
                    .iter()
                    .skip_while(|a| *a != "tsc")
                    .filter(|a| *a != "--pretty" && *a != "false")
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" ");
                let cmd = format!("{} {tsc}", setup.exec);
                steps.push_str(&run_step("Vérifier les types", &cmd));
                summary.push(format!("Vérifier les types ({cmd})"));
            }
        }
        if let Some(test) = script("test").filter(|t| t != NPM_DEFAULT_TEST) {
            let cmd = if pm == PackageManager::Bun && test.starts_with("bun test") {
                "bun test".to_owned()
            } else {
                (setup.run)("test")
            };
            steps.push_str(&run_step("Tests", &cmd));
            summary.push(format!("Tests ({cmd})"));
        }
        if script("build").is_some() {
            steps.push_str(&run_step("Build", &(setup.run)("build")));
            summary.push(format!("Build ({})", (setup.run)("build")));
        }
        jobs.push_str(&format!(
            "  node:\n    name: Node ({})\n    runs-on: ubuntu-latest\n    steps:\n{steps}",
            pm_name(pm)
        ));
    }

    if root.join("Cargo.toml").is_file() {
        if !jobs.is_empty() {
            jobs.push('\n');
        }
        jobs.push_str(
            "  rust:\n    name: Rust\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: dtolnay/rust-toolchain@stable\n        with:\n          components: clippy\n      - uses: Swatinem/rust-cache@v2\n",
        );
        jobs.push_str(&run_step(
            "Clippy",
            "cargo clippy --all-targets -- -D warnings",
        ));
        jobs.push_str(&run_step("Tests", "cargo test"));
        summary.push("Rust : cargo clippy (avertissements bloquants) puis cargo test".to_owned());
    }

    if jobs.is_empty() {
        return Err(ci_error(
            "ci.unsupported",
            "Projet non reconnu : ni package.json ni Cargo.toml à la racine du dossier.",
        ));
    }

    let content = format!(
        "# Généré par Design Code : vérifie le projet à chaque push sur {branch} et sur les pull requests.\nname: CI\n\non:\n  push:\n    branches: [{branch}]\n  pull_request:\n\npermissions:\n  contents: read\n\nconcurrency:\n  group: ci-${{{{ github.ref }}}}\n  cancel-in-progress: true\n\njobs:\n{jobs}"
    );

    let dir = root.join(".github").join("workflows");
    let ours = |name: &str| {
        std::fs::read_to_string(dir.join(name))
            .map(|c| c.starts_with("# Généré par Design Code"))
            .unwrap_or(false)
    };
    // `ci.yml` s'il est libre (ou déjà le nôtre), sinon un nom à part pour ne rien écraser.
    let name = if !dir.join("ci.yml").exists() || ours("ci.yml") {
        "ci.yml"
    } else {
        "design-code-ci.yml"
    };
    let path = format!(".github/workflows/{name}");
    Ok(GeneratedWorkflow {
        existing: std::fs::read_to_string(root.join(&path)).ok(),
        path,
        content,
        summary,
    })
}

fn pm_name(pm: PackageManager) -> &'static str {
    match pm {
        PackageManager::Bun => "bun",
        PackageManager::Pnpm => "pnpm",
        PackageManager::Yarn => "yarn",
        PackageManager::Npm => "npm",
    }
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
    fn parses_github_remotes() {
        for url in [
            "https://github.com/Andri4nina/Design-code.git",
            "https://github.com/Andri4nina/Design-code",
            "git@github.com:Andri4nina/Design-code.git",
            "ssh://git@github.com/Andri4nina/Design-code.git",
            "https://user@github.com/Andri4nina/Design-code.git",
        ] {
            let repo = parse_github_remote(url).unwrap_or_else(|| panic!("{url}"));
            assert_eq!(
                (repo.owner.as_str(), repo.name.as_str()),
                ("Andri4nina", "Design-code")
            );
            assert_eq!(repo.url, "https://github.com/Andri4nina/Design-code");
        }
        assert_eq!(parse_github_remote("https://gitlab.com/a/b.git"), None);
        assert_eq!(parse_github_remote("https://github.com/a"), None);
    }

    #[test]
    fn parses_runs_and_jobs() {
        let runs = parse_runs(&serde_json::json!({
            "workflow_runs": [{
                "id": 47396105202u64, "name": "release", "display_title": "Merge stage/test into main",
                "head_branch": "v0.16.0", "event": "push", "status": "completed", "conclusion": "success",
                "run_number": 42, "head_sha": "7b2fa15425e25026", "actor": { "login": "dev" },
                "created_at": "2026-12-04T18:00:00Z", "updated_at": "2026-12-04T18:30:00Z",
                "html_url": "https://github.com/o/r/actions/runs/47396105202"
            }]
        }));
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].id, 47396105202);
        assert_eq!(runs[0].commit, "7b2fa15");
        assert_eq!(runs[0].conclusion.as_deref(), Some("success"));
        assert_eq!(runs[0].actor.as_deref(), Some("dev"));

        let jobs = parse_jobs(&serde_json::json!({
            "jobs": [{
                "id": 1, "name": "build", "status": "completed", "conclusion": "failure",
                "started_at": null, "completed_at": null, "html_url": "u",
                "steps": [{ "number": 1, "name": "Tests", "status": "completed", "conclusion": "failure" }]
            }]
        }));
        assert_eq!(jobs[0].steps[0].conclusion.as_deref(), Some("failure"));
        assert_eq!(jobs[0].started_at, None);
    }

    #[test]
    fn tidies_logs() {
        let log = "2026-12-04T18:07:08.1234567Z ##[group]Run cargo test\n2026-12-04T18:07:09.0000000Z error: boom\nplain line";
        assert_eq!(
            tidy_log(log, 1000),
            "##[group]Run cargo test\nerror: boom\nplain line"
        );
        let cut = tidy_log(log, 10);
        assert!(cut.starts_with("… (début du journal coupé)\n"));
        assert!(cut.ends_with("plain line"));
    }

    #[test]
    fn workflow_for_bun_project() {
        let dir = project(&[
            (
                "package.json",
                r#"{"scripts":{"lint":"eslint .","test":"bun test","build":"vite build"},"devDependencies":{"typescript":"5"}}"#,
            ),
            ("bun.lock", ""),
            ("tsconfig.json", r#"{"include":["src"]}"#),
        ]);
        let wf = generate_workflow_for(dir.path(), "main").unwrap();
        assert_eq!(wf.path, ".github/workflows/ci.yml");
        assert_eq!(wf.existing, None);
        let c = &wf.content;
        assert!(c.contains("branches: [main]"));
        assert!(c.contains("oven-sh/setup-bun@v2"));
        assert!(c.contains("run: bun install --frozen-lockfile"));
        assert!(c.contains("run: bun run lint"));
        assert!(c.contains("run: bun x tsc --noEmit\n"), "{c}");
        assert!(c.contains("run: bun test"));
        assert!(c.contains("run: bun run build"));
        assert!(c.contains("group: ci-${{ github.ref }}"));
        assert!(!c.contains("rust:"));
        assert_eq!(wf.summary.len(), 5);
    }

    #[test]
    fn workflow_for_npm_and_rust() {
        let dir = project(&[
            (
                "package.json",
                &format!(
                    r#"{{"scripts":{{"test":"{}"}}}}"#,
                    NPM_DEFAULT_TEST.replace('"', "\\\"")
                ),
            ),
            ("package-lock.json", "{}"),
            ("Cargo.toml", "[package]"),
            (".github/workflows/ci.yml", "name: mine\n"),
        ]);
        let wf = generate_workflow_for(dir.path(), "master").unwrap();
        // ci.yml existe et n'est pas le nôtre : nom à part.
        assert_eq!(wf.path, ".github/workflows/design-code-ci.yml");
        let c = &wf.content;
        assert!(c.contains("cache: npm"));
        assert!(c.contains("run: npm ci"));
        assert!(
            !c.contains("Tests\n        run: npm run test"),
            "script test par défaut ignoré"
        );
        assert!(c.contains("  rust:\n"));
        assert!(c.contains("cargo clippy --all-targets -- -D warnings"));
        // YAML valide (structure).
        assert!(c.contains("jobs:\n  node:\n"));
    }

    #[test]
    fn unsupported_project() {
        let dir = project(&[("README.md", "x")]);
        let err = generate_workflow_for(dir.path(), "main").unwrap_err();
        assert_eq!(err.code(), "ci.unsupported");
    }
}
