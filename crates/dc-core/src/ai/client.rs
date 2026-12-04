//! Appels HTTP aux fournisseurs : liste des modèles et réponse en streaming.
use std::time::Duration;

use serde_json::{Value, json};

use super::keys::{self, Secret};
use super::stream::SseParser;
use super::{AiAccess, AiChatRequest, AiEvent, AiModel, AiProvider, CUSTOM, PROVIDERS, spec};
use crate::{CoreError, Result};

/// Où et comment joindre un fournisseur.
struct Endpoint {
    name: String,
    chat_url: String,
    models_url: String,
    key: Option<String>,
    anthropic: bool,
    local: bool,
}

fn ai_error(code: &'static str, message: impl Into<String>) -> CoreError {
    CoreError::Ai(code, message.into())
}

/// Catalogue avec l'état des clés (le secret lui-même n'en sort pas).
pub fn providers() -> Vec<AiProvider> {
    let mut list: Vec<AiProvider> = PROVIDERS
        .iter()
        .map(|p| AiProvider {
            id: p.id.into(),
            name: p.name.into(),
            access: p.access,
            free: p.free.map(Into::into),
            help_url: p.help_url.map(Into::into),
            base_url: p.chat_url.trim_end_matches("/chat/completions").to_string(),
            has_key: p.access == AiAccess::Key
                && keys::get(p.id)
                    .ok()
                    .flatten()
                    .is_some_and(|s| s.key.is_some_and(|k| !k.is_empty())),
            default_model: p.default_model.map(Into::into),
        })
        .collect();
    let custom = keys::get(CUSTOM).ok().flatten().unwrap_or_default();
    list.push(AiProvider {
        id: CUSTOM.into(),
        name: "Compatible OpenAI (personnalisé)".into(),
        access: AiAccess::Key,
        free: None,
        help_url: None,
        base_url: custom.base_url.unwrap_or_default(),
        has_key: custom.key.is_some_and(|k| !k.is_empty()),
        default_model: None,
    });
    list
}

/// Enregistre la clé (et l'adresse, pour « OpenAI-compatible ») ; une clé vide l'efface.
pub fn set_key(provider: &str, key: Option<String>, base_url: Option<String>) -> Result<()> {
    if provider == CUSTOM {
        let base_url = base_url.map(|u| u.trim().trim_end_matches('/').to_string());
        if let Some(u) = base_url.as_deref().filter(|u| !u.is_empty())
            && !(u.starts_with("https://") || is_loopback(u))
        {
            return Err(ai_error(
                "ai.invalid_url",
                "L'adresse doit commencer par https:// (ou http://localhost pour un serveur local).",
            ));
        }
        return keys::set(
            CUSTOM,
            &Secret {
                key: key.map(|k| k.trim().to_string()),
                base_url,
            },
        );
    }
    let p = spec(provider)
        .filter(|p| p.access == AiAccess::Key)
        .ok_or_else(|| {
            ai_error(
                "ai.unknown_provider",
                format!("{provider} n'utilise pas de clé."),
            )
        })?;
    keys::set(
        p.id,
        &Secret {
            key: key.map(|k| k.trim().to_string()),
            base_url: None,
        },
    )
}

fn is_loopback(url: &str) -> bool {
    ["http://localhost", "http://127.0.0.1", "http://[::1]"]
        .iter()
        .any(|p| url.starts_with(p))
}

fn endpoint(provider: &str) -> Result<Endpoint> {
    if provider == CUSTOM {
        let s = keys::get(CUSTOM)?.unwrap_or_default();
        let base = s.base_url.filter(|u| !u.is_empty()).ok_or_else(|| {
            ai_error(
                "ai.no_url",
                "Indiquez l'adresse de l'API compatible OpenAI dans les réglages de l'IA.",
            )
        })?;
        return Ok(Endpoint {
            name: "API personnalisée".into(),
            local: is_loopback(&base),
            chat_url: format!("{base}/chat/completions"),
            models_url: format!("{base}/models"),
            key: s.key.filter(|k| !k.is_empty()),
            anthropic: false,
        });
    }
    let p = spec(provider).ok_or_else(|| {
        ai_error(
            "ai.unknown_provider",
            format!("fournisseur inconnu : {provider}"),
        )
    })?;
    let key = if p.access == AiAccess::Key {
        keys::get(p.id)?
            .and_then(|s| s.key)
            .filter(|k| !k.is_empty())
    } else {
        None
    };
    Ok(Endpoint {
        name: p.name.into(),
        chat_url: p.chat_url.into(),
        models_url: p.models_url.into(),
        key,
        anthropic: p.id == "anthropic",
        local: p.access == AiAccess::Local,
    })
}

fn http() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .user_agent(concat!("DesignCode/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| ai_error("ai.http", e.to_string()))
}

fn authorize(req: reqwest::RequestBuilder, ep: &Endpoint) -> reqwest::RequestBuilder {
    let Some(key) = &ep.key else { return req };
    let req = req.bearer_auth(key);
    if ep.anthropic {
        req.header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
    } else {
        req
    }
}

fn send_error(ep: &Endpoint, e: reqwest::Error) -> CoreError {
    if ep.local && (e.is_connect() || e.is_timeout()) {
        return ai_error(
            "ai.local_offline",
            format!(
                "{} ne répond pas : lancez-le sur cet ordinateur, puis réessayez.",
                ep.name
            ),
        );
    }
    ai_error("ai.http", format!("{} injoignable : {e}", ep.name))
}

/// Message d'erreur d'une réponse HTTP en échec, lisible par l'utilisateur.
async fn status_error(ep: &Endpoint, resp: reqwest::Response) -> CoreError {
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    let detail = serde_json::from_str::<Value>(&body)
        .ok()
        .and_then(|v| {
            v["error"]["message"]
                .as_str()
                .or(v["error"].as_str())
                .or(v["message"].as_str())
                .map(String::from)
        })
        .unwrap_or_else(|| body.chars().take(300).collect());
    let (code, hint) = match status.as_u16() {
        401 | 403 => ("ai.unauthorized", "clé API absente ou refusée"),
        402 => ("ai.payment", "crédit épuisé chez le fournisseur"),
        404 => ("ai.not_found", "modèle ou adresse introuvable"),
        429 => (
            "ai.rate_limited",
            "limite de débit atteinte, réessayez dans un moment",
        ),
        _ => ("ai.http", "erreur du fournisseur"),
    };
    ai_error(code, format!("{} — {hint} ({status}) : {detail}", ep.name))
}

/// Modèles disponibles chez `provider`, gratuits d'abord.
pub async fn models(provider: &str) -> Result<Vec<AiModel>> {
    let ep = endpoint(provider)?;
    let resp = authorize(http()?.get(&ep.models_url), &ep)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| send_error(&ep, e))?;
    if !resp.status().is_success() {
        return Err(status_error(&ep, resp).await);
    }
    let body: Value = json_body(resp)
        .await
        .map_err(|e| ai_error("ai.http", format!("réponse illisible de {} : {e}", ep.name)))?;
    let mut list = parse_models(provider, ep.local, &body);
    list.sort_by(|a, b| {
        b.free
            .cmp(&a.free)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    list.dedup_by(|a, b| a.id == b.id);
    Ok(list)
}

async fn json_body(resp: reqwest::Response) -> std::result::Result<Value, String> {
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

fn parse_models(provider: &str, local: bool, body: &Value) -> Vec<AiModel> {
    let items: &[Value] = body
        .as_array()
        .or_else(|| body["data"].as_array())
        .or_else(|| body["models"].as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    items
        .iter()
        .filter_map(|m| {
            if provider == "pollinations" {
                // Seuls les modèles du niveau anonyme marchent sans compte.
                if m["tier"].as_str() != Some("anonymous") {
                    return None;
                }
                let id = m["name"].as_str()?;
                let name = m["description"].as_str().unwrap_or(id);
                return Some(AiModel {
                    id: id.into(),
                    name: name.into(),
                    free: true,
                });
            }
            let raw = m["id"].as_str()?;
            let id = raw.strip_prefix("models/").unwrap_or(raw);
            let name = m["name"]
                .as_str()
                .or(m["display_name"].as_str())
                .unwrap_or(id);
            let zero = |v: &Value| v.as_str().is_some_and(|s| s.parse::<f64>() == Ok(0.0));
            let free = local
                || id.ends_with(":free")
                || (provider == "openrouter"
                    && zero(&m["pricing"]["prompt"])
                    && zero(&m["pricing"]["completion"]));
            Some(AiModel {
                id: id.into(),
                name: name.into(),
                free,
            })
        })
        .collect()
}

/// Demande une réponse en streaming ; `on_event` reçoit le texte puis l'événement final.
pub async fn chat(req: &AiChatRequest, mut on_event: impl FnMut(AiEvent)) -> Result<()> {
    let ep = endpoint(&req.provider)?;
    let needs_key = req.provider == CUSTOM && !ep.local
        || spec(&req.provider).is_some_and(|p| p.access == AiAccess::Key);
    if needs_key && ep.key.is_none() {
        return Err(ai_error(
            "ai.no_key",
            format!(
                "{} demande une clé API : ajoutez-la dans les réglages de l'IA.",
                ep.name
            ),
        ));
    }
    let mut body = json!({
        "model": req.model,
        "messages": req.messages,
        "stream": true,
    });
    if let Some(tools) = req.tools.as_ref().filter(|t| !t.is_empty()) {
        body["tools"] = Value::Array(tools.clone());
    }
    if let Some(t) = req.temperature {
        body["temperature"] = json!(t);
    }
    let mut resp = authorize(http()?.post(&ep.chat_url), &ep)
        .header("content-type", "application/json")
        .header("accept", "text/event-stream")
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| send_error(&ep, e))?;
    if !resp.status().is_success() {
        return Err(status_error(&ep, resp).await);
    }
    let streaming = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.contains("event-stream"));
    if !streaming {
        // Réponse complète (serveur qui ignore `stream`) : même traitement, en un seul morceau.
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| ai_error("ai.http", e.to_string()))?;
        let mut p = SseParser::default();
        let mut line = b"data: ".to_vec();
        line.extend(bytes.iter().filter(|&&b| b != b'\n' && b != b'\r'));
        line.push(b'\n');
        p.push(&line).into_iter().for_each(&mut on_event);
        let (rest, done) = p.finish();
        rest.into_iter().for_each(&mut on_event);
        on_event(done);
        return Ok(());
    }
    let mut parser = SseParser::default();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| ai_error("ai.http", format!("flux interrompu : {e}")))?
    {
        parser.push(&chunk).into_iter().for_each(&mut on_event);
        if parser.is_done() {
            break;
        }
    }
    let (rest, done) = parser.finish();
    rest.into_iter().for_each(&mut on_event);
    on_event(done);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn modeles_openrouter_gratuits_reperes() {
        let body = json!({ "data": [
            { "id": "a/b:free", "name": "B", "pricing": { "prompt": "0.1", "completion": "0" } },
            { "id": "c/d", "name": "D", "pricing": { "prompt": "0", "completion": "0" } },
            { "id": "e/f", "name": "F", "pricing": { "prompt": "0.000001", "completion": "0.000002" } },
        ]});
        let m = parse_models("openrouter", false, &body);
        assert_eq!(
            m.iter().map(|m| m.free).collect::<Vec<_>>(),
            [true, true, false]
        );
    }

    #[test]
    fn modeles_pollinations_anonymes_seulement() {
        let body = json!([
            { "name": "openai-fast", "description": "Rapide", "tier": "anonymous" },
            { "name": "big", "description": "Gros", "tier": "seed" },
        ]);
        assert_eq!(
            parse_models("pollinations", false, &body),
            [AiModel {
                id: "openai-fast".into(),
                name: "Rapide".into(),
                free: true
            }]
        );
    }

    #[test]
    fn prefixe_models_de_gemini_retire() {
        let body = json!({ "data": [{ "id": "models/gemini-2.5-flash" }] });
        assert_eq!(
            parse_models("gemini", false, &body)[0].id,
            "gemini-2.5-flash"
        );
    }
}
