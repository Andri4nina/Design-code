//! Types échangés avec le WebView pour l'aperçu web (le processus est géré par le pont Tauri).
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum LogStream {
    Stdout,
    Stderr,
    /// Message de Design Code lui-même (lancement, arrêt).
    System,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct PreviewLog {
    pub stream: LogStream,
    pub line: String,
}

/// Événements envoyés pendant l'aperçu.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export)]
pub enum PreviewEvent {
    Log(PreviewLog),
    /// Le serveur répond : l'aperçu peut s'afficher.
    Ready {
        url: String,
    },
    /// Le processus s'est arrêté (`code` absent s'il a été tué).
    Exited {
        code: Option<i32>,
    },
}

/// État courant, pour réafficher l'aperçu après un rechargement du WebView.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PreviewStatus {
    pub run_id: String,
    pub command: String,
    pub url: Option<String>,
    pub running: bool,
    pub exit_code: Option<i32>,
    /// Dernières lignes de sortie (500 au plus).
    pub logs: Vec<PreviewLog>,
    /// Éditeur visuel : `None` s'il est actif, sinon la raison de son absence.
    pub visual_unavailable: Option<String>,
}

/// Retire les séquences d'échappement ANSI (couleurs, effacement) d'une ligne.
pub fn strip_ansi(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            out.push(c);
            continue;
        }
        match chars.peek() {
            // CSI : ESC [ … lettre finale
            Some('[') => {
                chars.next();
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            // OSC : ESC ] … BEL ou ESC \
            Some(']') => {
                chars.next();
                while let Some(c) = chars.next() {
                    if c == '\u{7}' || (c == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                        break;
                    }
                }
            }
            _ => {
                chars.next();
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retire_les_couleurs() {
        assert_eq!(
            strip_ansi("\u{1b}[32m➜\u{1b}[39m  \u{1b}[1mLocal\u{1b}[22m:   http://127.0.0.1:5173/"),
            "➜  Local:   http://127.0.0.1:5173/"
        );
        assert_eq!(strip_ansi("\u{1b}]0;titre\u{7}texte"), "texte");
        assert_eq!(strip_ansi("sans couleur"), "sans couleur");
    }

    #[test]
    fn evenements_serialises() {
        let e = PreviewEvent::Ready {
            url: "http://127.0.0.1:5173/".into(),
        };
        assert_eq!(
            serde_json::to_value(&e).unwrap(),
            serde_json::json!({ "type": "ready", "url": "http://127.0.0.1:5173/" })
        );
        let e = PreviewEvent::Log(PreviewLog {
            stream: LogStream::Stderr,
            line: "x".into(),
        });
        assert_eq!(
            serde_json::to_value(&e).unwrap(),
            serde_json::json!({ "type": "log", "stream": "stderr", "line": "x" })
        );
    }
}
