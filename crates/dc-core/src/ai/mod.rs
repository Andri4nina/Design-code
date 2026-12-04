//! Agent IA : fournisseurs de modèles, clés API et dialogue en streaming.
//!
//! Tous les fournisseurs passent par l'API « chat completions » d'OpenAI (format devenu commun :
//! Ollama, LM Studio, Groq, OpenRouter, Gemini, Mistral…). Les clés API vivent dans le trousseau
//! du système ([`keys`]) et ne sont jamais renvoyées au WebView : c'est ce module qui appelle le
//! fournisseur. La boucle de l'agent (outils, validations) est dans le WebView.

pub mod client;
pub mod keys;
pub mod stream;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

/// Comment le fournisseur est joint.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AiAccess {
    /// Service en ligne utilisable sans clé ni compte.
    Open,
    /// Serveur local (sur cette machine) : rien ne sort de l'ordinateur.
    Local,
    /// Service en ligne qui demande une clé API.
    Key,
}

/// Fournisseur du catalogue, tel que l'interface le voit (jamais la clé elle-même).
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AiProvider {
    pub id: String,
    pub name: String,
    pub access: AiAccess,
    /// Ce qui est gratuit chez ce fournisseur (ou `null` : payant).
    pub free: Option<String>,
    /// Page où créer une clé (ou installer le serveur local).
    pub help_url: Option<String>,
    /// Adresse de l'API (modifiable pour « OpenAI-compatible »).
    pub base_url: String,
    /// Une clé est enregistrée dans le trousseau.
    pub has_key: bool,
    /// Modèle proposé par défaut.
    pub default_model: Option<String>,
}

/// Fiche statique d'un fournisseur.
pub struct ProviderSpec {
    pub id: &'static str,
    pub name: &'static str,
    pub access: AiAccess,
    pub free: Option<&'static str>,
    pub help_url: Option<&'static str>,
    /// Point d'accès `…/chat/completions`.
    pub chat_url: &'static str,
    /// Liste des modèles (format OpenAI `{ data: [{ id }] }` sauf exceptions gérées dans `client`).
    pub models_url: &'static str,
    pub default_model: Option<&'static str>,
}

/// Fournisseur personnalisé : n'importe quelle API compatible OpenAI (adresse choisie par l'utilisateur).
pub const CUSTOM: &str = "custom";

/// Catalogue. Les mentions « gratuit » décrivent les offres publiques des fournisseurs (limites de débit).
pub const PROVIDERS: &[ProviderSpec] = &[
    ProviderSpec {
        id: "pollinations",
        name: "Pollinations",
        access: AiAccess::Open,
        free: Some("Gratuit sans compte ni clé, avec un débit limité"),
        help_url: Some("https://pollinations.ai"),
        chat_url: "https://text.pollinations.ai/openai",
        models_url: "https://text.pollinations.ai/models",
        default_model: Some("openai"),
    },
    ProviderSpec {
        id: "ollama",
        name: "Ollama (local)",
        access: AiAccess::Local,
        free: Some("Gratuit : les modèles tournent sur cet ordinateur"),
        help_url: Some("https://ollama.com/download"),
        chat_url: "http://127.0.0.1:11434/v1/chat/completions",
        models_url: "http://127.0.0.1:11434/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "lmstudio",
        name: "LM Studio (local)",
        access: AiAccess::Local,
        free: Some("Gratuit : les modèles tournent sur cet ordinateur"),
        help_url: Some("https://lmstudio.ai"),
        chat_url: "http://127.0.0.1:1234/v1/chat/completions",
        models_url: "http://127.0.0.1:1234/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "openrouter",
        name: "OpenRouter",
        access: AiAccess::Key,
        free: Some("Modèles « :free » gratuits avec un compte"),
        help_url: Some("https://openrouter.ai/keys"),
        chat_url: "https://openrouter.ai/api/v1/chat/completions",
        models_url: "https://openrouter.ai/api/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "groq",
        name: "Groq",
        access: AiAccess::Key,
        free: Some("Offre gratuite avec limites de débit"),
        help_url: Some("https://console.groq.com/keys"),
        chat_url: "https://api.groq.com/openai/v1/chat/completions",
        models_url: "https://api.groq.com/openai/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "gemini",
        name: "Google Gemini",
        access: AiAccess::Key,
        free: Some("Offre gratuite avec limites de débit"),
        help_url: Some("https://aistudio.google.com/apikey"),
        chat_url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        models_url: "https://generativelanguage.googleapis.com/v1beta/openai/models",
        default_model: None,
    },
    ProviderSpec {
        id: "mistral",
        name: "Mistral AI",
        access: AiAccess::Key,
        free: Some("Offre « Experiment » gratuite avec limites"),
        help_url: Some("https://console.mistral.ai/api-keys"),
        chat_url: "https://api.mistral.ai/v1/chat/completions",
        models_url: "https://api.mistral.ai/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "cerebras",
        name: "Cerebras",
        access: AiAccess::Key,
        free: Some("Offre gratuite avec limites de débit"),
        help_url: Some("https://cloud.cerebras.ai"),
        chat_url: "https://api.cerebras.ai/v1/chat/completions",
        models_url: "https://api.cerebras.ai/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "github",
        name: "GitHub Models",
        access: AiAccess::Key,
        free: Some("Gratuit avec un compte GitHub (jeton « models:read »), limites de débit"),
        help_url: Some("https://github.com/settings/personal-access-tokens"),
        chat_url: "https://models.github.ai/inference/chat/completions",
        models_url: "https://models.github.ai/catalog/models",
        default_model: Some("openai/gpt-4.1-mini"),
    },
    ProviderSpec {
        id: "huggingface",
        name: "Hugging Face",
        access: AiAccess::Key,
        free: Some("Crédits gratuits mensuels avec un compte"),
        help_url: Some("https://huggingface.co/settings/tokens"),
        chat_url: "https://router.huggingface.co/v1/chat/completions",
        models_url: "https://router.huggingface.co/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "deepseek",
        name: "DeepSeek",
        access: AiAccess::Key,
        free: None,
        help_url: Some("https://platform.deepseek.com/api_keys"),
        chat_url: "https://api.deepseek.com/v1/chat/completions",
        models_url: "https://api.deepseek.com/v1/models",
        default_model: Some("deepseek-chat"),
    },
    ProviderSpec {
        id: "openai",
        name: "OpenAI",
        access: AiAccess::Key,
        free: None,
        help_url: Some("https://platform.openai.com/api-keys"),
        chat_url: "https://api.openai.com/v1/chat/completions",
        models_url: "https://api.openai.com/v1/models",
        default_model: None,
    },
    ProviderSpec {
        id: "anthropic",
        name: "Anthropic",
        access: AiAccess::Key,
        free: None,
        help_url: Some("https://console.anthropic.com/settings/keys"),
        chat_url: "https://api.anthropic.com/v1/chat/completions",
        models_url: "https://api.anthropic.com/v1/models",
        default_model: None,
    },
];

pub fn spec(id: &str) -> Option<&'static ProviderSpec> {
    PROVIDERS.iter().find(|p| p.id == id)
}

/// Modèle proposé par un fournisseur.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AiModel {
    pub id: String,
    pub name: String,
    /// Gratuit chez ce fournisseur (connu seulement pour certains : OpenRouter, Pollinations, locaux).
    pub free: bool,
}

/// Demande de réponse : messages et outils au format OpenAI, transmis tels quels.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AiChatRequest {
    /// Identifiant choisi par l'interface (pour `ai_cancel`).
    pub id: String,
    pub provider: String,
    pub model: String,
    #[ts(type = "Array<unknown>")]
    pub messages: Vec<Value>,
    #[ts(type = "Array<unknown> | null")]
    pub tools: Option<Vec<Value>>,
    pub temperature: Option<f32>,
}

/// Appel d'outil demandé par le modèle (arguments JSON en texte, tels que reçus).
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AiToolCall {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

/// Événement du flux de réponse.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum AiEvent {
    /// Morceau de texte de la réponse.
    Text { text: String },
    /// Morceau de raisonnement (modèles qui l'exposent).
    Reasoning { text: String },
    /// Fin de la réponse : appels d'outils complets et raison de l'arrêt.
    Done {
        #[serde(rename = "toolCalls")]
        tool_calls: Vec<AiToolCall>,
        #[serde(rename = "finishReason")]
        finish_reason: Option<String>,
    },
}

/// Sortie d'une commande lancée par l'agent (après accord de l'utilisateur).
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AiCommandOutput {
    pub exit_code: Option<i32>,
    /// Sortie standard et d'erreur mêlées, tronquée au début si trop longue.
    pub output: String,
    pub truncated: bool,
    pub timed_out: bool,
}
