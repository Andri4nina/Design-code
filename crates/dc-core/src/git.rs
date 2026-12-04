//! Opérations Git minimales, via la commande `git` installée sur la machine.
//!
//! Design Code n'embarque pas Git : on appelle le `git` de l'utilisateur, qui respecte sa
//! configuration (identité, hooks, crochets de signature). Aucune opération réseau ici.
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use crate::error::GitError;
use crate::{CoreError, Result};

/// Résultat de [`switch_to_branch`].
#[derive(Debug, Clone, PartialEq)]
pub struct Switched {
    pub branch: String,
    /// `true` si la branche vient d'être créée, `false` si elle existait.
    pub created: bool,
}

pub(crate) fn git(repo: &Path, args: &[&str]) -> Result<Output> {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(repo).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Pas de fenêtre console furtive à chaque appel.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.output()
        .map_err(|e| CoreError::Git(GitError::Unavailable(e)))
}

pub(crate) fn stderr(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).trim().to_owned()
}

/// Vérifie que `repo` est dans un dépôt Git.
pub fn ensure_repo(repo: &Path) -> Result<()> {
    let out = git(repo, &["rev-parse", "--is-inside-work-tree"])?;
    if out.status.success() && out.stdout.starts_with(b"true") {
        Ok(())
    } else {
        Err(CoreError::Git(GitError::NotARepo))
    }
}

/// Racine du dépôt qui contient `path` (chemin canonique).
pub fn repo_root(path: &Path) -> Result<PathBuf> {
    let out = git(path, &["rev-parse", "--show-toplevel"])?;
    if !out.status.success() {
        return Err(CoreError::Git(GitError::NotARepo));
    }
    let raw = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    Ok(dunce::canonicalize(&raw).unwrap_or_else(|_| PathBuf::from(raw)))
}

/// Vrai si `path` est la racine de son dépôt (et pas un sous-dossier).
pub fn is_repo_root(path: &Path) -> Result<bool> {
    let here = dunce::canonicalize(path)?;
    Ok(repo_root(path)? == here)
}

/// Branche courante (`None` si HEAD est détachée).
pub fn current_branch(repo: &Path) -> Result<Option<String>> {
    let out = git(repo, &["symbolic-ref", "--quiet", "--short", "HEAD"])?;
    Ok(out
        .status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned()))
}

/// Bascule sur `branch`, en la créant depuis HEAD si elle n'existe pas.
/// Les modifications non commitées suivent (comportement de `git switch`).
pub fn switch_to_branch(repo: &Path, branch: &str) -> Result<Switched> {
    ensure_repo(repo)?;
    let check = git(repo, &["check-ref-format", "--branch", branch])?;
    if !check.status.success() {
        return Err(CoreError::Invalid(format!(
            "nom de branche invalide : {branch}"
        )));
    }
    let exists = git(
        repo,
        &[
            "show-ref",
            "--verify",
            "--quiet",
            &format!("refs/heads/{branch}"),
        ],
    )?
    .status
    .success();
    let out = if exists {
        git(repo, &["switch", branch])?
    } else {
        git(repo, &["switch", "-c", branch])?
    };
    if !out.status.success() {
        return Err(CoreError::Git(GitError::Failed(stderr(&out))));
    }
    Ok(Switched {
        branch: branch.to_owned(),
        created: !exists,
    })
}

/// Nom de branche `feat/<titre-normalisé>` pour une tâche.
pub fn branch_for_task(title: &str, task_id: &str) -> String {
    let mut slug = String::new();
    for c in title.chars().flat_map(fold_accent) {
        if c.is_ascii_alphanumeric() {
            slug.push(c.to_ascii_lowercase());
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-');
        }
        if slug.len() >= 40 {
            break;
        }
    }
    let slug = slug.trim_end_matches('-');
    if slug.is_empty() {
        let short: String = task_id
            .chars()
            .rev()
            .take(8)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        format!("feat/tache-{short}")
    } else {
        format!("feat/{slug}")
    }
}

/// Lettres accentuées courantes → ASCII (le reste devient séparateur).
fn fold_accent(c: char) -> std::iter::Once<char> {
    let folded = match c {
        'à' | 'â' | 'ä' | 'á' | 'ã' | 'À' | 'Â' | 'Ä' | 'Á' => 'a',
        'ç' | 'Ç' => 'c',
        'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
        'î' | 'ï' | 'í' | 'Î' | 'Ï' => 'i',
        'ô' | 'ö' | 'ó' | 'õ' | 'Ô' | 'Ö' => 'o',
        'ù' | 'û' | 'ü' | 'ú' | 'Ù' | 'Û' | 'Ü' => 'u',
        'ÿ' => 'y',
        'ñ' => 'n',
        'œ' | 'Œ' => 'o',
        'æ' | 'Æ' => 'a',
        other => other,
    };
    std::iter::once(folded)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(repo: &Path, args: &[&str]) {
        let out = git(repo, args).unwrap();
        assert!(out.status.success(), "git {args:?} : {}", stderr(&out));
    }

    /// Dépôt temporaire avec un commit (identité locale au dépôt).
    fn repo() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        run(p, &["init", "-q", "-b", "main"]);
        run(p, &["config", "user.email", "test@example.invalid"]);
        run(p, &["config", "user.name", "Test"]);
        run(p, &["config", "commit.gpgsign", "false"]);
        std::fs::write(p.join("a.txt"), "a").unwrap();
        run(p, &["add", "."]);
        run(p, &["commit", "-q", "-m", "init"]);
        dir
    }

    #[test]
    fn nom_de_branche() {
        assert_eq!(
            branch_for_task("Créer la page d'accueil", "x"),
            "feat/creer-la-page-d-accueil"
        );
        assert_eq!(
            branch_for_task("  Fix: bug #12 !! ", "x"),
            "feat/fix-bug-12"
        );
        assert_eq!(
            branch_for_task("???", "0193aaaa-bbbb-cccc-dddd-0123456789ab"),
            "feat/tache-456789ab"
        );
        assert!(branch_for_task(&"long ".repeat(30), "x").len() <= "feat/".len() + 41);
    }

    #[test]
    fn creer_puis_rebasculer() {
        let r = repo();
        let s = switch_to_branch(r.path(), "feat/essai").unwrap();
        assert!(s.created);
        assert_eq!(
            current_branch(r.path()).unwrap().as_deref(),
            Some("feat/essai")
        );
        run(r.path(), &["switch", "-q", "main"]);
        let s = switch_to_branch(r.path(), "feat/essai").unwrap();
        assert!(!s.created);
        assert_eq!(
            current_branch(r.path()).unwrap().as_deref(),
            Some("feat/essai")
        );
    }

    #[test]
    fn racine_ou_sous_dossier() {
        let r = repo();
        let sub = r.path().join("apps").join("web");
        std::fs::create_dir_all(&sub).unwrap();
        assert!(is_repo_root(r.path()).unwrap());
        assert!(!is_repo_root(&sub).unwrap());
        assert_eq!(
            repo_root(&sub).unwrap(),
            dunce::canonicalize(r.path()).unwrap()
        );
    }

    #[test]
    fn pas_un_depot() {
        let dir = tempfile::tempdir().unwrap();
        let e = switch_to_branch(dir.path(), "feat/x").unwrap_err();
        assert_eq!(e.code(), "git.not_repo");
    }

    #[test]
    fn nom_invalide() {
        let r = repo();
        let e = switch_to_branch(r.path(), "feat/a..b").unwrap_err();
        assert_eq!(e.code(), "core.invalid");
    }
}
