//! Lecture du flux SSE de « chat completions » : texte au fil de l'eau, appels d'outils reconstitués.
use serde_json::Value;

use super::{AiEvent, AiToolCall};

/// Accumule les octets reçus et produit les événements au fur et à mesure.
#[derive(Default)]
pub struct SseParser {
    buffer: Vec<u8>,
    calls: Vec<PartialCall>,
    finish_reason: Option<String>,
    done: bool,
}

#[derive(Default, Clone)]
struct PartialCall {
    id: String,
    name: String,
    arguments: String,
}

impl SseParser {
    /// Ajoute un morceau de flux ; renvoie les événements de texte complets qu'il contient.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<AiEvent> {
        self.buffer.extend_from_slice(chunk);
        let mut events = Vec::new();
        while let Some(pos) = self.buffer.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = self.buffer.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&line);
            self.line(line.trim(), &mut events);
        }
        events
    }

    /// Le serveur a envoyé `[DONE]`.
    pub fn is_done(&self) -> bool {
        self.done
    }

    /// Fin du flux : traite la dernière ligne sans saut de ligne et renvoie l'événement final.
    pub fn finish(mut self) -> (Vec<AiEvent>, AiEvent) {
        let mut events = Vec::new();
        if !self.buffer.is_empty() {
            let rest = String::from_utf8_lossy(&std::mem::take(&mut self.buffer)).to_string();
            self.line(rest.trim(), &mut events);
        }
        let tool_calls = self
            .calls
            .into_iter()
            .filter(|c| !c.name.is_empty())
            .enumerate()
            .map(|(i, c)| AiToolCall {
                id: if c.id.is_empty() {
                    format!("call_{i}")
                } else {
                    c.id
                },
                name: c.name,
                arguments: if c.arguments.trim().is_empty() {
                    "{}".into()
                } else {
                    c.arguments
                },
            })
            .collect();
        (
            events,
            AiEvent::Done {
                tool_calls,
                finish_reason: self.finish_reason,
            },
        )
    }

    fn line(&mut self, line: &str, events: &mut Vec<AiEvent>) {
        let Some(data) = line.strip_prefix("data:") else {
            return;
        };
        let data = data.trim();
        if data == "[DONE]" {
            self.done = true;
            return;
        }
        let Ok(value) = serde_json::from_str::<Value>(data) else {
            return;
        };
        let Some(choice) = value["choices"].get(0) else {
            return;
        };
        if let Some(reason) = choice["finish_reason"].as_str() {
            self.finish_reason = Some(reason.to_string());
        }
        // Certains serveurs renvoient un message complet (`message`) au lieu d'un `delta`.
        let delta = if choice["delta"].is_object() {
            &choice["delta"]
        } else {
            &choice["message"]
        };
        for key in ["reasoning", "reasoning_content"] {
            if let Some(t) = delta[key].as_str().filter(|t| !t.is_empty()) {
                events.push(AiEvent::Reasoning {
                    text: t.to_string(),
                });
            }
        }
        if let Some(t) = delta["content"].as_str().filter(|t| !t.is_empty()) {
            events.push(AiEvent::Text {
                text: t.to_string(),
            });
        }
        if let Some(calls) = delta["tool_calls"].as_array() {
            for (n, call) in calls.iter().enumerate() {
                let index = call["index"].as_u64().map(|i| i as usize).unwrap_or(n);
                if self.calls.len() <= index {
                    self.calls.resize(index + 1, PartialCall::default());
                }
                let slot = &mut self.calls[index];
                if let Some(id) = call["id"].as_str().filter(|s| !s.is_empty()) {
                    slot.id = id.to_string();
                }
                let f = &call["function"];
                if let Some(name) = f["name"].as_str() {
                    slot.name.push_str(name);
                }
                match &f["arguments"] {
                    Value::String(a) => slot.arguments.push_str(a),
                    Value::Null => {}
                    // Ollama peut envoyer les arguments déjà décodés.
                    other => slot.arguments.push_str(&other.to_string()),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texte_et_raisonnement_au_fil_de_l_eau() {
        let mut p = SseParser::default();
        let a = p.push(b"data: {\"choices\":[{\"delta\":{\"content\":\"Bon\"}}]}\n\ndata: {\"choi");
        assert_eq!(a, vec![AiEvent::Text { text: "Bon".into() }]);
        let b =
            p.push(b"ces\":[{\"delta\":{\"reasoning_content\":\"je\",\"content\":\"jour\"}}]}\n\n");
        assert_eq!(
            b,
            vec![
                AiEvent::Reasoning { text: "je".into() },
                AiEvent::Text {
                    text: "jour".into()
                }
            ]
        );
        p.push(
            b"data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n",
        );
        assert!(p.is_done());
        let (_, done) = p.finish();
        assert_eq!(
            done,
            AiEvent::Done {
                tool_calls: vec![],
                finish_reason: Some("stop".into())
            }
        );
    }

    #[test]
    fn appels_d_outils_reconstitues_par_index() {
        let mut p = SseParser::default();
        p.push(br#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read_file","arguments":"{\"pa"}}]}}]}"#);
        p.push(b"\n");
        p.push(br#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"th\":\"a.ts\"}"}},{"index":1,"id":"c2","function":{"name":"list_dir","arguments":{"path":"."}}}]},"finish_reason":"tool_calls"}]}"#);
        let (_, done) = p.finish();
        assert_eq!(
            done,
            AiEvent::Done {
                tool_calls: vec![
                    AiToolCall {
                        id: "c1".into(),
                        name: "read_file".into(),
                        arguments: "{\"path\":\"a.ts\"}".into()
                    },
                    AiToolCall {
                        id: "c2".into(),
                        name: "list_dir".into(),
                        arguments: "{\"path\":\".\"}".into()
                    },
                ],
                finish_reason: Some("tool_calls".into())
            }
        );
    }

    #[test]
    fn caracteres_multioctets_coupes_entre_deux_morceaux() {
        let mut p = SseParser::default();
        let line = "data: {\"choices\":[{\"delta\":{\"content\":\"é\"}}]}\n".as_bytes();
        let cut = line.iter().position(|&b| b == 0xC3).unwrap() + 1;
        assert!(p.push(&line[..cut]).is_empty());
        assert_eq!(
            p.push(&line[cut..]),
            vec![AiEvent::Text { text: "é".into() }]
        );
    }
}
