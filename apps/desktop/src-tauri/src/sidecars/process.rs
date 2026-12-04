//! Lancement des processus du projet (aperçu, tests) : sans fenêtre de console, et rattachés
//! à un Job Object sous Windows (groupe de processus sous Unix) pour tuer tout l'arbre d'un coup.
use std::process::{Child, Command};

/// Processus lancé et son arbre d'enfants.
pub struct Supervised {
    pub child: Child,
    #[cfg(windows)]
    job: Option<win32job::Job>,
}

/// Prépare `command` (pas de console, groupe de processus) puis la lance.
pub fn spawn(command: &mut Command) -> std::io::Result<Supervised> {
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
    let child = command.spawn()?;
    #[cfg(windows)]
    let job = bind_to_job(&child)
        .map_err(|e| log::warn!("Job Object indisponible : {e}"))
        .ok();
    Ok(Supervised {
        child,
        #[cfg(windows)]
        job,
    })
}

impl Supervised {
    /// Sépare le processus de son groupe (à garder pour l'arrêt).
    pub fn into_parts(self) -> (Child, Group) {
        (
            self.child,
            Group {
                #[cfg(windows)]
                job: self.job,
            },
        )
    }
}

/// Groupe de processus à détruire pour arrêter tout l'arbre.
pub struct Group {
    #[cfg(windows)]
    job: Option<win32job::Job>,
}

impl Group {
    /// Tue tout l'arbre de processus de `child` (puis `child` lui-même).
    pub fn kill(self, child: &mut Child) {
        #[cfg(windows)]
        drop(self.job); // kill-on-close : tout l'arbre de processus
        #[cfg(unix)]
        {
            let _ = Command::new("kill")
                .args(["-TERM", &format!("-{}", child.id())])
                .status();
        }
        let _ = child.kill();
    }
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
