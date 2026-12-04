//! Détection du type de projet web d'un dossier et de sa commande d'aperçu.
//!
//! Lecture seule du `package.json` racine et des fichiers de verrouillage : aucune commande
//! n'est exécutée ici. Frameworks reconnus pour l'aperçu : Vite et Next.js ; tout autre projet
//! avec un script `dev` est lancé tel quel (port proposé via la variable `PORT`).
use std::path::Path;

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use crate::{CoreError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Framework {
    Vite,
    Next,
    /// Script `dev` d'un autre outil : port non garanti.
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PackageManager {
    Bun,
    Pnpm,
    Yarn,
    Npm,
}

impl PackageManager {
    /// Exécutable à lancer (les gestionnaires Node sont des scripts `.cmd` sous Windows).
    pub fn program(self) -> &'static str {
        match (self, cfg!(windows)) {
            (PackageManager::Bun, _) => "bun",
            (PackageManager::Pnpm, true) => "pnpm.cmd",
            (PackageManager::Pnpm, false) => "pnpm",
            (PackageManager::Yarn, true) => "yarn.cmd",
            (PackageManager::Yarn, false) => "yarn",
            (PackageManager::Npm, true) => "npm.cmd",
            (PackageManager::Npm, false) => "npm",
        }
    }

    fn name(self) -> &'static str {
        match self {
            PackageManager::Bun => "bun",
            PackageManager::Pnpm => "pnpm",
            PackageManager::Yarn => "yarn",
            PackageManager::Npm => "npm",
        }
    }
}

/// Ce que Design Code sait lancer dans un dossier.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProjectInfo {
    /// `None` : pas de `package.json` à la racine.
    pub framework: Option<Framework>,
    pub package_manager: Option<PackageManager>,
    /// Contenu du script `dev`, s'il existe.
    pub dev_script: Option<String>,
    /// Commande affichée à l'utilisateur (sans le port), ex. `bun run dev`.
    pub command: Option<String>,
    /// `node_modules` absent : il faut installer les dépendances avant l'aperçu.
    pub needs_install: bool,
}

impl ProjectInfo {
    pub fn can_preview(&self) -> bool {
        self.dev_script.is_some()
    }
}

/// Commande à exécuter (programme, arguments) pour l'aperçu sur `port`.
#[derive(Debug, Clone, PartialEq)]
pub struct PreviewCommand {
    pub program: String,
    pub args: Vec<String>,
    /// Le framework accepte le port imposé : l'aperçu sera sur ce port.
    pub port_enforced: bool,
}

pub fn detect(root: &Path) -> Result<ProjectInfo> {
    let manifest_path = root.join("package.json");
    if !manifest_path.is_file() {
        return Ok(ProjectInfo {
            framework: None,
            package_manager: None,
            dev_script: None,
            command: None,
            needs_install: false,
        });
    }
    let raw = std::fs::read_to_string(&manifest_path)?;
    let manifest: Value = serde_json::from_str(&raw)
        .map_err(|e| CoreError::Invalid(format!("package.json illisible : {e}")))?;

    let dev_script = manifest
        .pointer("/scripts/dev")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let has_dep = |name: &str| {
        ["dependencies", "devDependencies"]
            .iter()
            .any(|k| manifest.get(k).and_then(|d| d.get(name)).is_some())
    };
    let script = dev_script.as_deref().unwrap_or("");
    let framework = if has_dep("next") || script.trim_start().starts_with("next") {
        Framework::Next
    } else if has_dep("vite") || script.trim_start().starts_with("vite") {
        Framework::Vite
    } else {
        Framework::Other
    };
    let pm = package_manager(root, &manifest);
    Ok(ProjectInfo {
        framework: Some(framework),
        package_manager: Some(pm),
        command: dev_script
            .as_ref()
            .map(|_| format!("{} run dev", pm.name())),
        dev_script,
        needs_install: !root.join("node_modules").is_dir(),
    })
}

fn package_manager(root: &Path, manifest: &Value) -> PackageManager {
    // Champ `packageManager` (Corepack) en priorité, puis fichiers de verrouillage.
    if let Some(declared) = manifest.get("packageManager").and_then(Value::as_str) {
        for pm in [
            PackageManager::Bun,
            PackageManager::Pnpm,
            PackageManager::Yarn,
            PackageManager::Npm,
        ] {
            if declared.starts_with(&format!("{}@", pm.name())) {
                return pm;
            }
        }
    }
    let has = |f: &str| root.join(f).is_file();
    if has("bun.lock") || has("bun.lockb") {
        PackageManager::Bun
    } else if has("pnpm-lock.yaml") {
        PackageManager::Pnpm
    } else if has("yarn.lock") {
        PackageManager::Yarn
    } else {
        PackageManager::Npm
    }
}

/// Commande d'aperçu pour `port` (`None` si le projet n'a pas de script `dev`).
///
/// `vite_config` : configuration Vite à imposer (`--config`), pour l'éditeur visuel.
pub fn preview_command(
    info: &ProjectInfo,
    port: u16,
    vite_config: Option<&str>,
) -> Option<PreviewCommand> {
    info.dev_script.as_ref()?;
    let pm = info.package_manager?;
    let port = port.to_string();
    let (extra, port_enforced): (Vec<&str>, bool) = match info.framework? {
        // Hôte IPv4 explicite : « localhost » peut ne résoudre qu'en ::1 avec Node récent.
        Framework::Vite => {
            let mut extra = vec!["--port", &port, "--strictPort", "--host", "127.0.0.1"];
            if let Some(config) = vite_config {
                extra.extend(["--config", config]);
            }
            (extra, true)
        }
        Framework::Next => (vec!["-p", &port, "-H", "127.0.0.1"], true),
        Framework::Other => (vec![], false),
    };
    let mut args = vec!["run".to_owned(), "dev".to_owned()];
    if !extra.is_empty() {
        // npm ne transmet les arguments au script qu'après `--`.
        if pm == PackageManager::Npm {
            args.push("--".into());
        }
        args.extend(extra.into_iter().map(str::to_owned));
    }
    Some(PreviewCommand {
        program: pm.program().to_owned(),
        args,
        port_enforced,
    })
}

/// Première URL locale (`http://localhost:5173/`…) trouvée dans une ligne de sortie.
pub fn local_url_in(line: &str) -> Option<String> {
    for host in ["http://localhost:", "http://127.0.0.1:", "http://[::1]:"] {
        if let Some(start) = line.find(host) {
            let rest = &line[start + host.len()..];
            let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
            if !digits.is_empty() {
                let host = if host.contains("[::1]") {
                    "http://[::1]:"
                } else {
                    "http://127.0.0.1:"
                };
                return Some(format!("{host}{digits}/"));
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (name, content) in files {
            std::fs::write(dir.path().join(name), content).unwrap();
        }
        dir
    }

    #[test]
    fn sans_package_json() {
        let d = project(&[]);
        let info = detect(d.path()).unwrap();
        assert_eq!(info.framework, None);
        assert!(!info.can_preview());
        assert_eq!(preview_command(&info, 4000, None), None);
    }

    #[test]
    fn vite_avec_bun() {
        let d = project(&[
            (
                "package.json",
                r#"{"scripts":{"dev":"vite"},"devDependencies":{"vite":"^7"}}"#,
            ),
            ("bun.lock", ""),
        ]);
        let info = detect(d.path()).unwrap();
        assert_eq!(info.framework, Some(Framework::Vite));
        assert_eq!(info.package_manager, Some(PackageManager::Bun));
        assert_eq!(info.command.as_deref(), Some("bun run dev"));
        assert!(info.needs_install);
        let cmd = preview_command(&info, 4100, None).unwrap();
        assert_eq!(cmd.program, "bun");
        assert_eq!(
            cmd.args,
            [
                "run",
                "dev",
                "--port",
                "4100",
                "--strictPort",
                "--host",
                "127.0.0.1"
            ]
        );
        assert!(cmd.port_enforced);
    }

    #[test]
    fn next_avec_npm() {
        let d = project(&[
            (
                "package.json",
                r#"{"scripts":{"dev":"next dev"},"dependencies":{"next":"16"}}"#,
            ),
            ("package-lock.json", "{}"),
        ]);
        let info = detect(d.path()).unwrap();
        assert_eq!(info.framework, Some(Framework::Next));
        let cmd = preview_command(&info, 3100, None).unwrap();
        assert_eq!(
            cmd.args,
            ["run", "dev", "--", "-p", "3100", "-H", "127.0.0.1"]
        );
        assert!(cmd.program.starts_with("npm"));
    }

    #[test]
    fn autre_outil_et_champ_package_manager() {
        let d = project(&[(
            "package.json",
            r#"{"packageManager":"pnpm@9.1.0","scripts":{"dev":"astro dev"}}"#,
        )]);
        let info = detect(d.path()).unwrap();
        assert_eq!(info.framework, Some(Framework::Other));
        assert_eq!(info.package_manager, Some(PackageManager::Pnpm));
        let cmd = preview_command(&info, 4000, None).unwrap();
        assert_eq!(cmd.args, ["run", "dev"]);
        assert!(!cmd.port_enforced);
    }

    #[test]
    fn sans_script_dev() {
        let d = project(&[("package.json", r#"{"scripts":{"build":"tsc"}}"#)]);
        let info = detect(d.path()).unwrap();
        assert!(!info.can_preview());
        assert_eq!(info.command, None);
    }

    #[test]
    fn package_json_invalide() {
        let d = project(&[("package.json", "{ oups")]);
        assert_eq!(detect(d.path()).unwrap_err().code(), "core.invalid");
    }

    #[test]
    fn url_dans_la_sortie() {
        assert_eq!(
            local_url_in("  ➜  Local:   http://localhost:5173/").as_deref(),
            Some("http://127.0.0.1:5173/")
        );
        assert_eq!(
            local_url_in("- Local: http://127.0.0.1:3000").as_deref(),
            Some("http://127.0.0.1:3000/")
        );
        assert_eq!(local_url_in("ready in 300 ms"), None);
        assert_eq!(local_url_in("http://localhost:/"), None);
    }
}
