//! Éditeur visuel (v1 : React + Tailwind + Vite).
//!
//! - **Instrumentation** : pour l'aperçu, Design Code écrit dans `node_modules/.design-code/` une
//!   configuration Vite qui charge celle du projet et ajoute un plugin. Le plugin marque chaque
//!   élément HTML des fichiers JSX/TSX avec `data-dc-loc="fichier:ligne:colonne"` et injecte un
//!   script de sélection dans la page. Les fichiers du projet ne sont jamais modifiés pour cela.
//! - **Modification** : à partir de la position d'une balise ouvrante, lecture et réécriture de
//!   son attribut `className` quand c'est une chaîne littérale. Une expression (`clsx(…)`,
//!   variable, gabarit avec `${}`) est refusée : l'utilisateur la modifie dans le code.
//!
//! Les positions échangées avec le WebView sont en unités UTF-16 (celles de JavaScript et de
//! Monaco), lignes et colonnes à partir de 1.
use std::path::{Component, Path};

use serde::Serialize;
use ts_rs::TS;

use crate::detect::{Framework, ProjectInfo};
use crate::{CoreError, Result};

/// Dossier (relatif à la racine du projet) des fichiers générés pour l'aperçu.
pub const VITE_DIR: &str = "node_modules/.design-code";
const PLUGIN: &str = include_str!("visual/plugin.mjs");
const OVERLAY: &str = include_str!("visual/overlay.js");
const CONFIG: &str = include_str!("visual/vite.config.mjs");

/// Raison pour laquelle l'éditeur visuel ne peut pas instrumenter l'aperçu (`None` : possible).
pub fn vite_unsupported_reason(info: &ProjectInfo) -> Option<&'static str> {
    if info.framework != Some(Framework::Vite) {
        return Some("éditeur visuel disponible pour les projets Vite uniquement");
    }
    let script = info.dev_script.as_deref().unwrap_or("").trim();
    let mut words = script.split_whitespace();
    if words.next() != Some("vite") {
        return Some("le script « dev » ne lance pas directement vite");
    }
    if script.contains("&&") || script.contains('|') || script.contains(';') {
        return Some("le script « dev » enchaîne plusieurs commandes");
    }
    if words.any(|w| w == "-c" || w == "--config" || w.starts_with("--config=")) {
        return Some("le script « dev » choisit déjà sa configuration Vite (--config)");
    }
    None
}

/// Écrit la configuration Vite instrumentée ; renvoie son chemin relatif à `root`.
pub fn install_vite(root: &Path) -> Result<String> {
    let dir = root.join(VITE_DIR);
    std::fs::create_dir_all(&dir)?;
    let overlay = serde_json::to_string(OVERLAY).expect("chaîne JSON");
    std::fs::write(
        dir.join("plugin.mjs"),
        PLUGIN.replace("__DC_OVERLAY__", &overlay),
    )?;
    std::fs::write(dir.join("vite.config.mjs"), CONFIG)?;
    Ok(format!("{VITE_DIR}/vite.config.mjs"))
}

/// Élément désigné dans la page d'aperçu, résolu dans le projet.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VisualTarget {
    /// Chemin absolu du fichier source.
    pub path: String,
    /// Chemin relatif à la racine du projet (affichage).
    pub relative: String,
    pub line: u32,
    pub column: u32,
}

/// Résout `fichier:ligne:colonne` (valeur de `data-dc-loc`) dans `root`.
pub fn locate(root: &Path, loc: &str) -> Result<VisualTarget> {
    let invalid = || CoreError::InvalidPath(format!("emplacement d'élément invalide : {loc}"));
    let mut parts = loc.rsplitn(3, ':');
    let column: u32 = parts
        .next()
        .and_then(|c| c.parse().ok())
        .ok_or_else(invalid)?;
    let line: u32 = parts
        .next()
        .and_then(|l| l.parse().ok())
        .ok_or_else(invalid)?;
    let relative = parts.next().filter(|f| !f.is_empty()).ok_or_else(invalid)?;
    let rel = Path::new(relative);
    if line == 0
        || column == 0
        || !rel
            .components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err(invalid());
    }
    let canonical_root = dunce::canonicalize(root)?;
    let path = dunce::canonicalize(root.join(rel))
        .map_err(|_| CoreError::NotFound(relative.to_owned()))?;
    if !path.starts_with(&canonical_root) || !path.is_file() {
        return Err(invalid());
    }
    Ok(VisualTarget {
        path: path.to_string_lossy().into_owned(),
        relative: relative.to_owned(),
        line,
        column,
    })
}

/// Valeur de l'attribut de classes d'un élément.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum ClassValue {
    /// Pas d'attribut `className`.
    Missing,
    /// Chaîne littérale : modifiable.
    Static { value: String },
    /// Expression : non modifiable par l'éditeur visuel.
    Dynamic { expression: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ElementSource {
    pub tag: String,
    pub classes: ClassValue,
}

/// Remplacement à appliquer au texte (positions UTF-16, `end` exclu).
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TextEdit {
    pub start: u32,
    pub end: u32,
    pub text: String,
}

/// Lit la balise ouvrante en `line:column` et son attribut de classes.
pub fn inspect(source: &str, line: u32, column: u32) -> Result<ElementSource> {
    let tag = opening_tag(source, line, column)?;
    let classes = match tag.class_attr() {
        None => ClassValue::Missing,
        Some(attr) => match &attr.value {
            Value::Literal { start, end } => ClassValue::Static {
                value: source[*start..*end].to_owned(),
            },
            Value::Expression { start, end } => ClassValue::Dynamic {
                expression: source[*start..*end].to_owned(),
            },
            Value::None => ClassValue::Static {
                value: String::new(),
            },
        },
    };
    Ok(ElementSource {
        tag: tag.name,
        classes,
    })
}

/// Modification qui donne `classes` à l'élément en `line:column` (`None` : rien à changer).
///
/// Les classes sont normalisées (un espace entre chaque) ; une liste vide retire l'attribut.
pub fn set_classes(
    source: &str,
    line: u32,
    column: u32,
    classes: &str,
) -> Result<Option<TextEdit>> {
    if let Some(c) = classes
        .chars()
        .find(|c| matches!(c, '"' | '\'' | '`' | '{' | '}' | '<' | '>' | '\\'))
    {
        return Err(visual(
            "visual.invalid_class",
            format!("caractère « {c} » interdit dans une classe"),
        ));
    }
    let classes = classes.split_whitespace().collect::<Vec<_>>().join(" ");
    let tag = opening_tag(source, line, column)?;
    let (start, end, text) = match tag.class_attr() {
        None if classes.is_empty() => return Ok(None),
        None => (
            tag.name_end,
            tag.name_end,
            format!(" className=\"{classes}\""),
        ),
        Some(attr) => match &attr.value {
            Value::Expression { .. } => {
                return Err(visual(
                    "visual.dynamic_class",
                    "les classes de cet élément sont calculées (expression) : modifiez-les dans le code",
                ));
            }
            _ if classes.is_empty() => (attr.space_start, attr.end, String::new()),
            Value::Literal { start, end } if source[*start..*end] == classes => return Ok(None),
            Value::Literal { start, end } => (*start, *end, classes),
            Value::None => (attr.name_end, attr.end, format!("=\"{classes}\"")),
        },
    };
    Ok(Some(TextEdit {
        start: utf16_len(&source[..start]),
        end: utf16_len(&source[..end]),
        text,
    }))
}

fn visual(code: &'static str, message: impl Into<String>) -> CoreError {
    CoreError::Visual(code, message.into())
}

fn utf16_len(s: &str) -> u32 {
    s.encode_utf16().count() as u32
}

/// Position en octets de `line:column` (colonne en unités UTF-16).
fn byte_offset(source: &str, line: u32, column: u32) -> Option<usize> {
    let mut start = 0;
    for _ in 1..line {
        start += source[start..].find('\n')? + 1;
    }
    let mut units = 1;
    for (i, c) in source[start..].char_indices() {
        if units == column {
            return Some(start + i);
        }
        if c == '\n' {
            return None;
        }
        units += c.len_utf16() as u32;
    }
    None
}

#[derive(Debug)]
enum Value {
    None,
    /// Contenu d'une chaîne littérale (sans les guillemets), entre `"…"` ou `{"…"}`.
    Literal {
        start: usize,
        end: usize,
    },
    /// Contenu d'une expression entre accolades.
    Expression {
        start: usize,
        end: usize,
    },
}

#[derive(Debug)]
struct Attr {
    name: String,
    /// Début de l'espace qui précède l'attribut (pour le retirer avec lui).
    space_start: usize,
    name_end: usize,
    end: usize,
    value: Value,
}

struct OpeningTag {
    name: String,
    name_end: usize,
    attrs: Vec<Attr>,
}

impl OpeningTag {
    fn class_attr(&self) -> Option<&Attr> {
        self.attrs
            .iter()
            .find(|a| a.name == "className")
            .or_else(|| self.attrs.iter().find(|a| a.name == "class"))
    }
}

fn opening_tag(source: &str, line: u32, column: u32) -> Result<OpeningTag> {
    let stale = || {
        visual(
            "visual.stale",
            "l'élément n'est plus à cet emplacement (fichier modifié) : sélectionnez-le à nouveau",
        )
    };
    let unreadable = || {
        visual(
            "visual.syntax",
            "balise non reconnue : modifiez cet élément dans le code",
        )
    };
    let at = byte_offset(source, line, column).ok_or_else(stale)?;
    let b = source.as_bytes();
    if b.get(at) != Some(&b'<') {
        return Err(stale());
    }
    let mut i = at + 1;
    while i < b.len() && (b[i].is_ascii_alphanumeric() || b"_$.:-".contains(&b[i])) {
        i += 1;
    }
    let name = source[at + 1..i].to_owned();
    let host = name.bytes().next().is_some_and(|c| c.is_ascii_lowercase())
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-');
    if !host {
        return Err(stale());
    }
    let name_end = i;
    let mut attrs = Vec::new();
    loop {
        let space_start = i;
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        match b.get(i) {
            None => return Err(unreadable()),
            Some(b'>') => break,
            Some(b'/') if b.get(i + 1) == Some(&b'>') => break,
            Some(b'{') => {
                i = skip_braces(b, i).ok_or_else(unreadable)?;
            }
            Some(c) if c.is_ascii_alphabetic() || *c == b'_' || *c == b'$' => {
                let name_start = i;
                while i < b.len() && (b[i].is_ascii_alphanumeric() || b"_$:-".contains(&b[i])) {
                    i += 1;
                }
                let attr_name = source[name_start..i].to_owned();
                let name_end = i;
                let mut j = i;
                while j < b.len() && b[j].is_ascii_whitespace() {
                    j += 1;
                }
                let value = if b.get(j) == Some(&b'=') {
                    j += 1;
                    while j < b.len() && b[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    match b.get(j) {
                        Some(&q @ (b'"' | b'\'')) => {
                            let close = source[j + 1..].find(q as char).ok_or_else(unreadable)?;
                            let (start, end) = (j + 1, j + 1 + close);
                            i = end + 1;
                            Value::Literal { start, end }
                        }
                        Some(b'{') => {
                            let close = skip_braces(b, j).ok_or_else(unreadable)?;
                            i = close;
                            literal_in_braces(source, j + 1, close - 1).unwrap_or(
                                Value::Expression {
                                    start: j + 1,
                                    end: close - 1,
                                },
                            )
                        }
                        _ => return Err(unreadable()),
                    }
                } else {
                    Value::None
                };
                attrs.push(Attr {
                    name: attr_name,
                    space_start,
                    name_end,
                    end: i,
                    value,
                });
            }
            Some(_) => return Err(unreadable()),
        }
    }
    Ok(OpeningTag {
        name,
        name_end,
        attrs,
    })
}

/// `{"…"}`, `{'…'}` ou `` {`…`} `` (sans `${` ni échappement) : chaîne littérale.
fn literal_in_braces(source: &str, start: usize, end: usize) -> Option<Value> {
    let inner = &source[start..end];
    let trimmed = inner.trim();
    let q = trimmed.chars().next()?;
    if !matches!(q, '"' | '\'' | '`') || trimmed.len() < 2 || !trimmed.ends_with(q) {
        return None;
    }
    let content = &trimmed[1..trimmed.len() - 1];
    if content.contains(q) || content.contains('\\') || (q == '`' && content.contains("${")) {
        return None;
    }
    let offset = start + (inner.len() - inner.trim_start().len()) + 1;
    Some(Value::Literal {
        start: offset,
        end: offset + content.len(),
    })
}

/// Position juste après l'accolade fermante qui correspond à celle en `open`.
fn skip_braces(b: &[u8], open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut i = open;
    while i < b.len() {
        match b[i] {
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(i + 1);
                }
            }
            q @ (b'"' | b'\'') => {
                i += 1;
                while i < b.len() && b[i] != q {
                    if b[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
            }
            b'`' => {
                i += 1;
                while i < b.len() && b[i] != b'`' {
                    match b[i] {
                        b'\\' => i += 1,
                        b'$' if b.get(i + 1) == Some(&b'{') => i = skip_braces(b, i + 1)? - 1,
                        _ => {}
                    }
                    i += 1;
                }
            }
            b'/' if b.get(i + 1) == Some(&b'/') => {
                while i < b.len() && b[i] != b'\n' {
                    i += 1;
                }
            }
            b'/' if b.get(i + 1) == Some(&b'*') => {
                i += 2;
                while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') {
                    i += 1;
                }
                i += 1;
            }
            _ => {}
        }
        i += 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: &str = "export function App() {\n  const n = 2;\n  return (\n    <main className=\"p-4 text-sm\">\n      <h1 className={\"font-bold\"}>Écrit 🎨</h1>\n      <p className={clsx(\"a\", n > 1 && \"b\")} onClick={() => { go(); }}>x</p>\n      <img src=\"a.png\" alt='' />\n      <Card className=\"x\" />\n    </main>\n  );\n}\n";

    fn apply(source: &str, e: &TextEdit) -> String {
        let units: Vec<u16> = source.encode_utf16().collect();
        let mut out = units[..e.start as usize].to_vec();
        out.extend(e.text.encode_utf16());
        out.extend(&units[e.end as usize..]);
        String::from_utf16(&out).unwrap()
    }

    #[test]
    fn lit_les_classes() {
        let main = inspect(APP, 4, 5).unwrap();
        assert_eq!(main.tag, "main");
        assert_eq!(
            main.classes,
            ClassValue::Static {
                value: "p-4 text-sm".into()
            }
        );
        assert_eq!(
            inspect(APP, 5, 7).unwrap().classes,
            ClassValue::Static {
                value: "font-bold".into()
            }
        );
        assert!(matches!(
            inspect(APP, 6, 7).unwrap().classes,
            ClassValue::Dynamic { expression } if expression.starts_with("clsx(")
        ));
        assert_eq!(inspect(APP, 7, 7).unwrap().classes, ClassValue::Missing);
        // Composant (majuscule) ou mauvaise position : refusé.
        assert_eq!(inspect(APP, 8, 7).unwrap_err().code(), "visual.stale");
        assert_eq!(inspect(APP, 4, 6).unwrap_err().code(), "visual.stale");
    }

    #[test]
    fn remplace_ajoute_et_retire() {
        let e = set_classes(APP, 4, 5, "  p-6   text-sm ").unwrap().unwrap();
        assert!(apply(APP, &e).contains("<main className=\"p-6 text-sm\">"));

        // Après un emoji et des accents sur la ligne précédente : positions UTF-16 justes.
        let e = set_classes(APP, 5, 7, "font-bold text-2xl")
            .unwrap()
            .unwrap();
        assert!(apply(APP, &e).contains("<h1 className={\"font-bold text-2xl\"}>Écrit 🎨</h1>"));

        let e = set_classes(APP, 7, 7, "rounded").unwrap().unwrap();
        assert!(apply(APP, &e).contains("<img className=\"rounded\" src=\"a.png\" alt='' />"));

        let e = set_classes(APP, 4, 5, "").unwrap().unwrap();
        assert!(apply(APP, &e).contains("    <main>\n"));

        assert_eq!(set_classes(APP, 4, 5, "p-4 text-sm").unwrap(), None);
        assert_eq!(set_classes(APP, 7, 7, " ").unwrap(), None);
        assert_eq!(
            set_classes(APP, 6, 7, "a").unwrap_err().code(),
            "visual.dynamic_class"
        );
        assert_eq!(
            set_classes(APP, 4, 5, "p-4\" onClick=\"x")
                .unwrap_err()
                .code(),
            "visual.invalid_class"
        );
    }

    #[test]
    fn positions_hors_fichier() {
        assert_eq!(inspect(APP, 99, 1).unwrap_err().code(), "visual.stale");
        assert_eq!(inspect(APP, 4, 99).unwrap_err().code(), "visual.stale");
        let crlf = APP.replace('\n', "\r\n");
        assert_eq!(inspect(&crlf, 4, 5).unwrap().tag, "main");
    }

    #[test]
    fn emplacement_dans_le_projet() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/App.tsx"), APP).unwrap();
        let t = locate(dir.path(), "src/App.tsx:4:5").unwrap();
        assert_eq!(
            (t.line, t.column, t.relative.as_str()),
            (4, 5, "src/App.tsx")
        );
        assert!(t.path.ends_with("App.tsx"));
        for bad in [
            "../x.tsx:1:1",
            "src/App.tsx:0:1",
            "src/App.tsx",
            "src/Nope.tsx:1:1",
        ] {
            assert!(locate(dir.path(), bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn script_dev_compatible() {
        let info = |script: &str| ProjectInfo {
            framework: Some(Framework::Vite),
            package_manager: None,
            dev_script: Some(script.into()),
            command: None,
            needs_install: false,
        };
        assert_eq!(vite_unsupported_reason(&info("vite")), None);
        assert_eq!(vite_unsupported_reason(&info("vite --open")), None);
        assert!(vite_unsupported_reason(&info("vite --config other.ts")).is_some());
        assert!(vite_unsupported_reason(&info("tsc && vite")).is_some());
        assert!(vite_unsupported_reason(&info("concurrently vite x")).is_some());
    }

    #[test]
    fn fichiers_generes() {
        let dir = tempfile::tempdir().unwrap();
        let config = install_vite(dir.path()).unwrap();
        assert_eq!(config, "node_modules/.design-code/vite.config.mjs");
        let plugin = std::fs::read_to_string(dir.path().join(VITE_DIR).join("plugin.mjs")).unwrap();
        assert!(!plugin.contains("__DC_OVERLAY__"));
        assert!(plugin.contains("const OVERLAY = \"// Script de sélection"));
    }
}
