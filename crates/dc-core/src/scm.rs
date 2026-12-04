//! Contrôle de source (Git) du dossier ouvert : état des fichiers, index, diff, commit, historique.
//!
//! Comme `git.rs`, on appelle le `git` de l'utilisateur (identité, hooks, signature). Aucune
//! opération réseau (pas de push/pull ici). Les chemins échangés avec l'interface sont relatifs à
//! la racine du dépôt, séparés par `/` (forme de Git).
use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::GitError;
use crate::git::{git, repo_root, stderr};
use crate::{CoreError, Result};

/// Nature d'une modification, côté index ou côté copie de travail.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ChangeKind {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    /// Type changé (fichier ↔ lien symbolique…).
    Typechange,
    /// Fichier inconnu de Git.
    Untracked,
}

/// Un fichier modifié.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ScmChange {
    /// Chemin relatif à la racine du dépôt.
    pub path: String,
    /// Ancien chemin d'un fichier renommé ou copié (dans l'index).
    pub orig_path: Option<String>,
    /// Modification enregistrée dans l'index (prête à être validée).
    pub staged: Option<ChangeKind>,
    /// Modification de la copie de travail, pas encore dans l'index.
    pub unstaged: Option<ChangeKind>,
    /// Conflit de fusion non résolu.
    pub conflicted: bool,
}

/// État du dépôt qui contient le dossier ouvert.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ScmStatus {
    /// Racine du dépôt (chemin absolu, séparateurs `/`).
    pub root: String,
    /// Branche courante (`None` : HEAD détachée).
    pub branch: Option<String>,
    /// Commit courant (`None` : aucun commit encore).
    pub head: Option<String>,
    /// Le dépôt n'a encore aucun commit.
    pub initial: bool,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub changes: Vec<ScmChange>,
}

/// Version d'un fichier à lire pour un diff.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ScmRev {
    /// Dernier commit.
    Head,
    /// Index (ce qui sera validé).
    Index,
}

/// Commit de l'historique.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ScmCommit {
    pub hash: String,
    pub short: String,
    pub subject: String,
    pub author: String,
    /// Date ISO 8601 (auteur).
    pub date: String,
}

fn failed(out: &std::process::Output) -> CoreError {
    CoreError::Git(GitError::Failed(stderr(out)))
}

fn run(repo: &Path, args: &[&str]) -> Result<String> {
    let out = git(repo, args)?;
    if !out.status.success() {
        return Err(failed(&out));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

fn kind(c: u8) -> Option<ChangeKind> {
    match c {
        b'A' => Some(ChangeKind::Added),
        b'M' => Some(ChangeKind::Modified),
        b'D' => Some(ChangeKind::Deleted),
        b'R' => Some(ChangeKind::Renamed),
        b'C' => Some(ChangeKind::Copied),
        b'T' => Some(ChangeKind::Typechange),
        _ => None,
    }
}

/// État du dépôt qui contient `path` (`git status --porcelain=v2`).
pub fn status(path: &Path) -> Result<ScmStatus> {
    let root = repo_root(path)?;
    let raw = run(
        &root,
        &[
            "status",
            "--porcelain=v2",
            "--branch",
            "-z",
            "--untracked-files=all",
        ],
    )?;
    let mut st = ScmStatus {
        root: root.to_string_lossy().replace('\\', "/"),
        branch: None,
        head: None,
        initial: false,
        upstream: None,
        ahead: 0,
        behind: 0,
        changes: Vec::new(),
    };
    let mut fields = raw.split('\0').filter(|f| !f.is_empty());
    while let Some(entry) = fields.next() {
        if let Some(header) = entry.strip_prefix("# ") {
            let (key, value) = header.split_once(' ').unwrap_or((header, ""));
            match key {
                "branch.oid" => {
                    st.initial = value == "(initial)";
                    st.head = (!st.initial).then(|| value.to_owned());
                }
                "branch.head" if value != "(detached)" => st.branch = Some(value.to_owned()),
                "branch.upstream" => st.upstream = Some(value.to_owned()),
                "branch.ab" => {
                    for part in value.split(' ') {
                        if let Some(n) = part.strip_prefix('+') {
                            st.ahead = n.parse().unwrap_or(0);
                        } else if let Some(n) = part.strip_prefix('-') {
                            st.behind = n.parse().unwrap_or(0);
                        }
                    }
                }
                _ => {}
            }
            continue;
        }
        let bytes = entry.as_bytes();
        match bytes.first() {
            // 1 XY sub mH mI mW hH hI chemin
            Some(b'1') => {
                let xy = &bytes[2..4];
                let path = entry.splitn(9, ' ').nth(8).unwrap_or_default();
                st.changes.push(ScmChange {
                    path: path.to_owned(),
                    orig_path: None,
                    staged: kind(xy[0]),
                    unstaged: kind(xy[1]),
                    conflicted: false,
                });
            }
            // 2 XY sub mH mI mW hH hI Xscore chemin \0 ancien chemin
            Some(b'2') => {
                let xy = &bytes[2..4];
                let path = entry.splitn(10, ' ').nth(9).unwrap_or_default();
                let orig = fields.next().map(str::to_owned);
                st.changes.push(ScmChange {
                    path: path.to_owned(),
                    orig_path: orig,
                    staged: kind(xy[0]),
                    unstaged: kind(xy[1]),
                    conflicted: false,
                });
            }
            // u XY sub m1 m2 m3 mW h1 h2 h3 chemin
            Some(b'u') => {
                let path = entry.splitn(11, ' ').nth(10).unwrap_or_default();
                st.changes.push(ScmChange {
                    path: path.to_owned(),
                    orig_path: None,
                    staged: None,
                    unstaged: Some(ChangeKind::Modified),
                    conflicted: true,
                });
            }
            Some(b'?') => st.changes.push(ScmChange {
                path: entry[2..].to_owned(),
                orig_path: None,
                staged: None,
                unstaged: Some(ChangeKind::Untracked),
                conflicted: false,
            }),
            _ => {}
        }
    }
    st.changes.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(st)
}

/// Refuse les chemins qui pourraient sortir du dépôt ou être lus comme des options.
fn check_paths(paths: &[String]) -> Result<()> {
    if paths.is_empty() {
        return Err(CoreError::Invalid("aucun fichier indiqué".into()));
    }
    for p in paths {
        let bad = p.is_empty()
            || p.starts_with('-')
            || p.starts_with('/')
            || p.contains('\\')
            || p.contains(':')
            || p.split('/').any(|s| s == "..");
        if bad {
            return Err(CoreError::Invalid(format!("chemin refusé : {p}")));
        }
    }
    Ok(())
}

fn with_paths<'a>(args: &[&'a str], paths: &'a [String]) -> Vec<&'a str> {
    let mut all: Vec<&str> = args.to_vec();
    all.push("--");
    all.extend(paths.iter().map(String::as_str));
    all
}

/// Ajoute à l'index (suppressions comprises). `paths` : relatifs à la racine du dépôt.
pub fn stage(path: &Path, paths: &[String]) -> Result<()> {
    check_paths(paths)?;
    let root = repo_root(path)?;
    run(&root, &with_paths(&["add", "-A"], paths)).map(drop)
}

/// Ajoute toutes les modifications du dépôt à l'index.
pub fn stage_all(path: &Path) -> Result<()> {
    let root = repo_root(path)?;
    run(&root, &["add", "-A"]).map(drop)
}

/// Retire de l'index (la copie de travail ne change pas).
pub fn unstage(path: &Path, paths: &[String]) -> Result<()> {
    check_paths(paths)?;
    let root = repo_root(path)?;
    let has_head = git(&root, &["rev-parse", "--verify", "--quiet", "HEAD"])?
        .status
        .success();
    if has_head {
        run(&root, &with_paths(&["restore", "--staged"], paths)).map(drop)
    } else {
        // Pas encore de commit : `restore --staged` n'a pas de référence.
        run(&root, &with_paths(&["rm", "--cached", "-r", "-q"], paths)).map(drop)
    }
}

/// Annule les modifications non indexées de fichiers suivis (retour à la version de l'index).
/// Les fichiers non suivis ne sont jamais supprimés ici.
pub fn discard(path: &Path, paths: &[String]) -> Result<()> {
    check_paths(paths)?;
    let root = repo_root(path)?;
    run(&root, &with_paths(&["restore", "--worktree"], paths)).map(drop)
}

/// Contenu d'un fichier à une version donnée ; `None` s'il n'y existe pas (fichier nouveau).
pub fn show(path: &Path, file: &str, rev: ScmRev) -> Result<Option<String>> {
    check_paths(std::slice::from_ref(&file.to_owned()))?;
    let root = repo_root(path)?;
    let spec = match rev {
        ScmRev::Head => format!("HEAD:{file}"),
        ScmRev::Index => format!(":{file}"),
    };
    let out = git(&root, &["show", &spec])?;
    if !out.status.success() {
        return Ok(None);
    }
    Ok(Some(String::from_utf8_lossy(&out.stdout).into_owned()))
}

/// Diff de l'index par rapport au dernier commit (pour rédiger le message), tronqué à `max` octets.
pub fn diff_staged(path: &Path, max: usize) -> Result<String> {
    let root = repo_root(path)?;
    let stat = run(&root, &["diff", "--cached", "--stat", "--no-color"])?;
    let diff = run(
        &root,
        &["diff", "--cached", "--no-color", "--no-ext-diff", "-U2"],
    )?;
    let mut out = format!("{stat}\n{diff}");
    if out.len() > max {
        let mut cut = max;
        while !out.is_char_boundary(cut) {
            cut -= 1;
        }
        out.truncate(cut);
        out.push_str("\n… (diff tronqué)");
    }
    Ok(out)
}

/// Valide l'index. Les hooks du dépôt s'exécutent (comme en ligne de commande). Renvoie le commit.
pub fn commit(path: &Path, message: &str) -> Result<ScmCommit> {
    let message = message.trim();
    if message.is_empty() {
        return Err(CoreError::Invalid("message de commit vide".into()));
    }
    let root = repo_root(path)?;
    run(&root, &["commit", "-q", "-m", message])?;
    log(path, 1)?
        .into_iter()
        .next()
        .ok_or_else(|| CoreError::Git(GitError::Failed("commit introuvable".into())))
}

/// Branches locales, triées par nom.
pub fn branches(path: &Path) -> Result<Vec<String>> {
    let root = repo_root(path)?;
    let out = run(&root, &["branch", "--format=%(refname:short)"])?;
    let mut list: Vec<String> = out
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('('))
        .map(str::to_owned)
        .collect();
    list.sort();
    Ok(list)
}

/// Bascule sur une branche locale existante (`git switch`). Git refuse si des modifications
/// non validées seraient écrasées : l'erreur remonte telle quelle.
pub fn checkout(path: &Path, branch: &str) -> Result<()> {
    if !branches(path)?.iter().any(|b| b == branch) {
        return Err(CoreError::Invalid(format!("branche inconnue : {branch}")));
    }
    let root = repo_root(path)?;
    run(&root, &["switch", "--quiet", branch]).map(drop)
}

/// Derniers commits de la branche courante (vide si le dépôt n'en a aucun).
pub fn log(path: &Path, limit: u32) -> Result<Vec<ScmCommit>> {
    let root = repo_root(path)?;
    let n = format!("-n{}", limit.clamp(1, 200));
    let out = git(
        &root,
        &["log", &n, "-z", "--format=%H%x1f%h%x1f%s%x1f%an%x1f%aI"],
    )?;
    if !out.status.success() {
        // Dépôt sans commit : pas d'historique, pas d'erreur.
        let has_head = git(&root, &["rev-parse", "--verify", "--quiet", "HEAD"])?
            .status
            .success();
        return if has_head {
            Err(failed(&out))
        } else {
            Ok(Vec::new())
        };
    }
    Ok(String::from_utf8_lossy(&out.stdout)
        .split('\0')
        .filter_map(|rec| {
            let mut f = rec.trim_start_matches('\n').split('\x1f');
            Some(ScmCommit {
                hash: f.next().filter(|h| !h.is_empty())?.to_owned(),
                short: f.next()?.to_owned(),
                subject: f.next()?.to_owned(),
                author: f.next()?.to_owned(),
                date: f.next()?.to_owned(),
            })
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sh(repo: &Path, args: &[&str]) {
        let out = git(repo, args).unwrap();
        assert!(out.status.success(), "git {args:?} : {}", stderr(&out));
    }

    fn repo(with_commit: bool) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        sh(p, &["init", "-q", "-b", "main"]);
        sh(p, &["config", "user.email", "test@example.invalid"]);
        sh(p, &["config", "user.name", "Test"]);
        sh(p, &["config", "commit.gpgsign", "false"]);
        if with_commit {
            std::fs::write(p.join("a.txt"), "a\n").unwrap();
            std::fs::write(p.join("b.txt"), "b\n").unwrap();
            sh(p, &["add", "."]);
            sh(p, &["commit", "-q", "-m", "init"]);
        }
        dir
    }

    fn change<'a>(st: &'a ScmStatus, path: &str) -> &'a ScmChange {
        st.changes.iter().find(|c| c.path == path).unwrap()
    }

    #[test]
    fn etat_index_et_copie_de_travail() {
        let r = repo(true);
        let p = r.path();
        std::fs::write(p.join("a.txt"), "a modifié\n").unwrap();
        std::fs::remove_file(p.join("b.txt")).unwrap();
        std::fs::create_dir_all(p.join("dossier avec espace")).unwrap();
        std::fs::write(p.join("dossier avec espace/é.txt"), "x").unwrap();
        std::fs::write(p.join("c.txt"), "c").unwrap();
        sh(p, &["add", "c.txt"]);

        let st = status(p).unwrap();
        assert_eq!(st.branch.as_deref(), Some("main"));
        assert!(!st.initial);
        assert_eq!(change(&st, "a.txt").unstaged, Some(ChangeKind::Modified));
        assert_eq!(change(&st, "a.txt").staged, None);
        assert_eq!(change(&st, "b.txt").unstaged, Some(ChangeKind::Deleted));
        assert_eq!(change(&st, "c.txt").staged, Some(ChangeKind::Added));
        assert_eq!(
            change(&st, "dossier avec espace/é.txt").unstaged,
            Some(ChangeKind::Untracked)
        );

        stage(p, &["a.txt".into(), "b.txt".into()]).unwrap();
        let st = status(p).unwrap();
        assert_eq!(change(&st, "a.txt").staged, Some(ChangeKind::Modified));
        assert_eq!(change(&st, "b.txt").staged, Some(ChangeKind::Deleted));

        unstage(p, &["a.txt".into()]).unwrap();
        let st = status(p).unwrap();
        assert_eq!(change(&st, "a.txt").staged, None);
        assert_eq!(change(&st, "a.txt").unstaged, Some(ChangeKind::Modified));
    }

    #[test]
    fn renommage() {
        let r = repo(true);
        let p = r.path();
        sh(p, &["mv", "a.txt", "renomme.txt"]);
        let st = status(p).unwrap();
        let c = change(&st, "renomme.txt");
        assert_eq!(c.staged, Some(ChangeKind::Renamed));
        assert_eq!(c.orig_path.as_deref(), Some("a.txt"));
    }

    #[test]
    fn diff_versions_et_annulation() {
        let r = repo(true);
        let p = r.path();
        std::fs::write(p.join("a.txt"), "index\n").unwrap();
        stage(p, &["a.txt".into()]).unwrap();
        std::fs::write(p.join("a.txt"), "travail\n").unwrap();
        assert_eq!(
            show(p, "a.txt", ScmRev::Head).unwrap().as_deref(),
            Some("a\n")
        );
        assert_eq!(
            show(p, "a.txt", ScmRev::Index).unwrap().as_deref(),
            Some("index\n")
        );
        assert_eq!(show(p, "nouveau.txt", ScmRev::Head).unwrap(), None);

        discard(p, &["a.txt".into()]).unwrap();
        let on_disk = std::fs::read_to_string(p.join("a.txt")).unwrap();
        assert_eq!(on_disk.replace("\r\n", "\n"), "index\n");
    }

    #[test]
    fn commit_et_historique() {
        let r = repo(true);
        let p = r.path();
        std::fs::write(p.join("a.txt"), "v2\n").unwrap();
        stage_all(p).unwrap();
        let c = commit(p, "  feat: deuxième version\n\ncorps  ").unwrap();
        assert_eq!(c.subject, "feat: deuxième version");
        let log = log(p, 10).unwrap();
        assert_eq!(log.len(), 2);
        assert_eq!(log[0].hash, c.hash);
        assert_eq!(log[1].subject, "init");
        assert!(status(p).unwrap().changes.is_empty());
        assert_eq!(commit(p, "   ").unwrap_err().code(), "core.invalid");
        // Rien dans l'index : git refuse, l'erreur remonte.
        assert_eq!(commit(p, "vide").unwrap_err().code(), "git.failed");
    }

    #[test]
    fn depot_sans_commit() {
        let r = repo(false);
        let p = r.path();
        std::fs::write(p.join("x.txt"), "x").unwrap();
        stage(p, &["x.txt".into()]).unwrap();
        let st = status(p).unwrap();
        assert!(st.initial);
        assert_eq!(st.head, None);
        assert_eq!(change(&st, "x.txt").staged, Some(ChangeKind::Added));
        unstage(p, &["x.txt".into()]).unwrap();
        let st = status(p).unwrap();
        assert_eq!(change(&st, "x.txt").unstaged, Some(ChangeKind::Untracked));
        assert!(log(p, 5).unwrap().is_empty());
    }

    #[test]
    fn sous_dossier_du_depot() {
        let r = repo(true);
        let sub = r.path().join("apps");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("n.txt"), "n").unwrap();
        let st = status(&sub).unwrap();
        // Chemins relatifs à la racine du dépôt, pas au dossier ouvert.
        assert!(st.changes.iter().any(|c| c.path == "apps/n.txt"));
        stage(&sub, &["apps/n.txt".into()]).unwrap();
        assert_eq!(
            change(&status(&sub).unwrap(), "apps/n.txt").staged,
            Some(ChangeKind::Added)
        );
    }

    #[test]
    fn chemins_refuses() {
        let r = repo(true);
        for bad in ["../x", "-x", "/etc/passwd", "a/../../b", "C:/x", "a\\b", ""] {
            let e = stage(r.path(), &[bad.into()]).unwrap_err();
            assert_eq!(e.code(), "core.invalid", "{bad}");
        }
        assert_eq!(stage(r.path(), &[]).unwrap_err().code(), "core.invalid");
    }

    #[test]
    fn pas_un_depot() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(status(dir.path()).unwrap_err().code(), "git.not_repo");
    }

    #[test]
    fn branches_et_bascule() {
        let r = repo(true);
        let p = r.path();
        sh(p, &["branch", "feat/b"]);
        sh(p, &["branch", "fix/a"]);
        assert_eq!(branches(p).unwrap(), ["feat/b", "fix/a", "main"]);
        checkout(p, "fix/a").unwrap();
        assert_eq!(status(p).unwrap().branch.as_deref(), Some("fix/a"));
        assert_eq!(checkout(p, "inconnue").unwrap_err().code(), "core.invalid");
        // Modification qui serait écrasée par la bascule : Git refuse.
        sh(p, &["switch", "-q", "main"]);
        std::fs::write(
            p.join("a.txt"),
            "sur main
",
        )
        .unwrap();
        sh(p, &["commit", "-qam", "main"]);
        std::fs::write(
            p.join("a.txt"),
            "local
",
        )
        .unwrap();
        assert_eq!(checkout(p, "fix/a").unwrap_err().code(), "git.failed");
    }
}
