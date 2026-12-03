use std::time::Instant;

use serde::Deserialize;
use serde_json::{Value, json};

use super::diagnostics;
use super::model::{GlossaryEntry, ModelThinking, ThinkingLevel, ThinkingProtocol};

pub trait Completer: Send + Sync {
    fn complete(&self, system: &str, user: &str) -> Result<String, String>;
    fn complete_with_model(&self, model: &str, system: &str, user: &str) -> Result<String, String> {
        let _ = model;
        self.complete(system, user)
    }
}

pub struct MockCompleter;

impl Completer for MockCompleter {
    fn complete(&self, system: &str, user: &str) -> Result<String, String> {
        if system.contains("只输出译文") {
            Ok(format!("译：{user}"))
        } else {
            Ok(user.trim().to_string())
        }
    }
}

pub struct OpenAiCompleter {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    translate_thinking: ModelThinking,
    polish_thinking: ModelThinking,
}

pub fn normalize_base_url(raw: &str) -> String {
    let mut url = raw.trim().trim_end_matches('/').to_string();
    if url.is_empty() {
        return url;
    }
    let lower = url.to_ascii_lowercase();
    if lower == "https://generativelanguage.googleapis.com/v1beta/openai" {
        return url;
    }
    if !lower
        .rsplit('/')
        .next()
        .is_some_and(|part| part.starts_with('v') && part[1..].chars().all(|c| c.is_ascii_digit()))
    {
        url.push_str("/v1");
    }
    url
}

impl OpenAiCompleter {
    pub fn new(base_url: &str, api_key: &str, model: &str) -> Result<Self, String> {
        let base_url = normalize_base_url(base_url);
        if base_url.is_empty() {
            return Err("模型服务 Endpoint 不能为空".into());
        }
        if model.trim().is_empty() {
            return Err("模型 ID 不能为空".into());
        }
        Ok(Self {
            base_url,
            api_key: if api_key.trim().is_empty() {
                "local".into()
            } else {
                api_key.trim().into()
            },
            model: model.trim().into(),
            translate_thinking: ModelThinking::default(),
            polish_thinking: ModelThinking::default(),
        })
    }
    pub fn with_thinking(mut self, translate: ModelThinking, polish: ModelThinking) -> Self {
        self.translate_thinking = translate;
        self.polish_thinking = polish;
        self
    }

    fn request_body(
        &self,
        model: &str,
        system: &str,
        user: &str,
        thinking: ModelThinking,
    ) -> Result<Value, String> {
        let mut body = json!({
            "model": if model.trim().is_empty() { &self.model } else { model },
            "temperature": 0.1,
            "max_tokens": 2000,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user}
            ]
        });
        apply_thinking(&mut body, &self.base_url, thinking)?;
        Ok(body)
    }

    fn request(
        &self,
        model: &str,
        system: &str,
        user: &str,
        thinking: ModelThinking,
    ) -> Result<String, String> {
        let model = if model.trim().is_empty() {
            &self.model
        } else {
            model
        };
        let started = Instant::now();
        let tracing = diagnostics::active();
        if tracing {
            let safe_model = model.len() <= 160
                && !model.starts_with('/')
                && !model.contains("..")
                && (!model.contains(&self.api_key) || self.api_key == "local")
                && model
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"._-:/".contains(&byte))
                && !model.contains("://");
            diagnostics::record(
                "model.request",
                json!({
                    "model": safe_model.then_some(model),
                    "thinking": thinking,
                    "timeout_ms": 120_000,
                    "input_bytes": user.len(),
                }),
            );
        }
        let mut receipt = json!(null);
        let result = (|| {
            let body = self
                .request_body(model, system, user, thinking)
                .map_err(CompletionError::Configuration)?;
            let url = format!("{}/chat/completions", self.base_url);
            let response = ureq::post(&url)
                .timeout(std::time::Duration::from_secs(120))
                .set("Authorization", &format!("Bearer {}", self.api_key))
                .set("Content-Type", "application/json")
                .send_json(body);
            if tracing {
                match &response {
                    Ok(response) | Err(ureq::Error::Status(_, response)) => {
                        let request_id = ["x-request-id", "request-id", "x-ms-request-id"]
                            .iter()
                            .find_map(|name| response.header(name))
                            .filter(|id| safe_request_id(id, &self.api_key, system, user));
                        receipt =
                            json!({ "http_status": response.status(), "request_id": request_id });
                    }
                    Err(ureq::Error::Transport(err)) => {
                        receipt = json!({ "transport_error": format!("{:?}", err.kind()) });
                    }
                }
            }
            let response = response.map_err(|error| CompletionError::Request(Box::new(error)))?;
            let value: Value = response.into_json().map_err(CompletionError::InvalidJson)?;
            if value
                .pointer("/choices/0/finish_reason")
                .and_then(Value::as_str)
                == Some("length")
            {
                return Err(CompletionError::Truncated);
            }
            let content = value
                .pointer("/choices/0/message/content")
                .and_then(Value::as_str)
                .ok_or(CompletionError::MissingContent)?
                .trim();
            if content.is_empty() {
                return Err(CompletionError::EmptyContent);
            }
            Ok(content.to_string())
        })();
        if tracing {
            receipt["duration_ms"] = json!(started.elapsed().as_millis());
            match &result {
                Ok(content) => {
                    receipt["outcome"] = json!("ok");
                    receipt["output_bytes"] = json!(content.len());
                }
                Err(error) => {
                    receipt["outcome"] = json!("failed");
                    receipt["error_kind"] = json!(error.kind());
                }
            }
            diagnostics::record("model.response", receipt);
        }
        result.map_err(|error| error.to_string())
    }
}

#[derive(Debug, thiserror::Error)]
enum CompletionError {
    #[error("{0}")]
    Configuration(String),
    #[error("模型服务请求失败: {0}")]
    Request(Box<ureq::Error>),
    #[error("解析模型服务响应失败: {0}")]
    InvalidJson(std::io::Error),
    #[error("模型服务输出达到长度上限，返回内容不完整")]
    Truncated,
    #[error("模型服务响应缺少 choices[0].message.content 文本")]
    MissingContent,
    #[error("模型服务返回空内容")]
    EmptyContent,
}

impl CompletionError {
    fn kind(&self) -> &'static str {
        match self {
            Self::Configuration(_) => "invalid_configuration",
            Self::Request(error) => match error.as_ref() {
                ureq::Error::Transport(_) => "transport",
                ureq::Error::Status(_, _) => "http_status",
            },
            Self::InvalidJson(_) => "invalid_json",
            Self::Truncated => "length_limit",
            Self::MissingContent => "missing_content",
            Self::EmptyContent => "empty_content",
        }
    }
}

fn safe_request_id(id: &str, api_key: &str, system: &str, user: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
        && ![api_key, system, user]
            .iter()
            .any(|value| !value.is_empty() && id.contains(*value))
}

impl Completer for OpenAiCompleter {
    fn complete(&self, system: &str, user: &str) -> Result<String, String> {
        self.request(&self.model, system, user, self.translate_thinking)
    }

    fn complete_with_model(&self, model: &str, system: &str, user: &str) -> Result<String, String> {
        self.request(model, system, user, self.polish_thinking)
    }
}

fn endpoint_thinking_protocol(base_url: &str) -> ThinkingProtocol {
    let host = base_url
        .split_once("://")
        .and_then(|(_, rest)| rest.split('/').next())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match host.as_str() {
        "api.openai.com" => ThinkingProtocol::OpenAi,
        "generativelanguage.googleapis.com" => ThinkingProtocol::Gemini,
        "ollama.com" => ThinkingProtocol::Ollama,
        "api.deepseek.com" => ThinkingProtocol::DeepSeek,
        "dashscope.aliyuncs.com" | "dashscope-intl.aliyuncs.com" | "dashscope-us.aliyuncs.com" => {
            ThinkingProtocol::DashScope
        }
        "openrouter.ai" => ThinkingProtocol::OpenRouter,
        _ => ThinkingProtocol::Auto,
    }
}

fn apply_thinking(body: &mut Value, base_url: &str, thinking: ModelThinking) -> Result<(), String> {
    use ThinkingLevel::{Default, High, Low, Medium, Off};
    use ThinkingProtocol::{
        Auto, DashScope, DeepSeek, Gemini, Ollama, OpenAi, OpenRouter, ReasoningEffort,
        VllmTemplate,
    };

    let level = thinking.level;
    if level == Default {
        return Ok(());
    }
    let protocol = match thinking.protocol {
        Auto => endpoint_thinking_protocol(base_url),
        explicit => explicit,
    };
    let effort = match level {
        Low => Some("low"),
        Medium => Some("medium"),
        High => Some("high"),
        _ => None,
    };
    let enabled = level != Off;
    let model = body["model"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();

    match protocol {
        Auto => return Err("无法自动识别此端点的思考协议，请在模型设置中手动选择".into()),
        OpenAi | ReasoningEffort | Gemini | Ollama => {
            if !enabled {
                if protocol == Gemini
                    && (model.starts_with("gemini-2.5-pro")
                        || model.starts_with("gemini-3")
                        || model.starts_with("gemini-4"))
                {
                    return Err("该 Gemini 模型不支持关闭思考，可尝试选择低级别".into());
                }
                if protocol == Ollama && (model == "gpt-oss" || model.starts_with("gpt-oss:")) {
                    return Err("GPT-OSS 不支持关闭思考，可选择低级别".into());
                }
            }
            body["reasoning_effort"] = json!(if enabled {
                effort.unwrap_or("medium")
            } else {
                "none"
            });
            if protocol == OpenAi {
                let fields = body.as_object_mut().expect("completion request object");
                fields.remove("temperature");
                fields.remove("max_tokens");
                fields.insert(
                    "max_completion_tokens".into(),
                    json!(if enabled { 8192 } else { 2000 }),
                );
            }
        }
        DeepSeek => {
            body["thinking"] = json!({ "type": if enabled { "enabled" } else { "disabled" } });
            if let Some(effort) = effort {
                body["reasoning_effort"] = json!(match effort {
                    "low" => "low",
                    "medium" => "high",
                    _ => "max",
                });
            }
        }
        DashScope => {
            body["enable_thinking"] = json!(enabled);
            if let Some(budget) = match level {
                Low => Some(1024),
                Medium => Some(2048),
                High => Some(4096),
                _ => None,
            } {
                body["thinking_budget"] = json!(budget);
            }
        }
        OpenRouter => {
            body["reasoning"] = match effort {
                Some(effort) => json!({ "enabled": true, "effort": effort }),
                None => json!({ "enabled": enabled }),
            };
        }
        VllmTemplate => {
            if effort.is_some() {
                return Err("此 vLLM 思考协议只提供开关，请选择开启或关闭".into());
            }
            body["chat_template_kwargs"] = json!({ "enable_thinking": enabled });
        }
    }
    if enabled && protocol != OpenAi {
        body["max_tokens"] = json!(8192);
    }
    Ok(())
}

pub fn list_models(base_url: &str, api_key: &str) -> Result<Vec<String>, String> {
    let base = normalize_base_url(base_url);
    if base.is_empty() {
        return Err("Endpoint 为空".into());
    }
    let key = if api_key.trim().is_empty() {
        "local"
    } else {
        api_key.trim()
    };
    let response = ureq::get(&format!("{base}/models"))
        .timeout(std::time::Duration::from_secs(30))
        .set("Authorization", &format!("Bearer {key}"))
        .call()
        .map_err(|err| format!("拉取模型列表失败: {err}"))?;
    #[derive(Deserialize)]
    struct Model {
        id: String,
    }
    #[derive(Deserialize)]
    struct ModelList {
        data: Vec<Model>,
    }

    let list: ModelList = response
        .into_json()
        .map_err(|err| format!("解析模型列表失败: {err}"))?;
    let mut models = list
        .data
        .into_iter()
        .map(|model| model.id)
        .collect::<Vec<_>>();
    if models.iter().any(|id| id.trim().is_empty()) {
        return Err("模型列表包含空模型 ID".into());
    }
    models.sort();
    models.dedup();
    Ok(models)
}

pub fn translate_system(target: &str, glossary: &[GlossaryEntry]) -> String {
    let mut prompt =
        format!("你是字幕翻译器。把用户给出的原文译成{target}。只输出译文，不要解释，不要编号。");
    if !glossary.is_empty() {
        prompt.push_str("\n固定译法：\n");
        for entry in glossary {
            if !entry.source.trim().is_empty() {
                prompt.push_str(&format!("- {} => {}\n", entry.source, entry.target));
            }
        }
    }
    prompt
}

pub fn translate_user(text: &str, glossary: &[GlossaryEntry]) -> String {
    if glossary.is_empty() {
        return text.to_string();
    }
    let mut user = String::from("请只翻译当前这一段。术语优先：\n");
    for entry in glossary {
        if !entry.source.trim().is_empty() {
            user.push_str(&format!("- {} => {}\n", entry.source, entry.target));
        }
    }
    user.push_str("原文：\n");
    user.push_str(text);
    user
}

pub fn polish_system() -> &'static str {
    "轻修当前字幕段的原文。只纠正有把握的识别错字、漏字、断句及标点问题。不确定时保留原文。保留原语言、原意、语气、专名、数字和事实，不改写、不补充、不翻译。原文无明显问题时原样输出。只输出这一段文本。"
}

pub fn polish_translation_system(target: &str, glossary: &[GlossaryEntry]) -> String {
    let mut prompt = format!(
        "你正在润色已翻译成{target}的一段字幕。让译文更自然、简洁、流畅，保留原有含义、语气、事实、专名、数字和约定译法。不要增删信息、改变语言或合并字幕段。只输出润色后的这一段文本，不加解释。"
    );
    for entry in glossary {
        if !entry.target.trim().is_empty() {
            prompt.push_str(&format!("\n保留术语译法：{}", entry.target));
        }
    }
    prompt
}

pub fn document_system() -> &'static str {
    "你是文稿整理助手。把口播转录整理为结构清晰的 Markdown，保留事实，不要虚构。"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_v1_suffix() {
        assert_eq!(
            normalize_base_url("http://127.0.0.1:11434"),
            "http://127.0.0.1:11434/v1"
        );
        assert_eq!(
            normalize_base_url("http://127.0.0.1:11434/v1/"),
            "http://127.0.0.1:11434/v1"
        );
    }
    #[test]
    fn thinking_controls_match_the_endpoint_protocol() {
        use ThinkingLevel::{Default, High, Low, Medium, Off, On};
        use ThinkingProtocol::{Auto, Ollama, ReasoningEffort, VllmTemplate};

        for (url, model, protocol, level, pointer, expected) in [
            (
                "https://api.openai.com",
                "gpt-5.4",
                Auto,
                Off,
                "/reasoning_effort",
                json!("none"),
            ),
            (
                "https://api.deepseek.com",
                "deepseek-flash",
                Auto,
                High,
                "/reasoning_effort",
                json!("max"),
            ),
            (
                "https://api.deepseek.com",
                "deepseek-flash",
                Auto,
                Off,
                "/thinking/type",
                json!("disabled"),
            ),
            (
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
                "qwen-plus",
                Auto,
                Medium,
                "/thinking_budget",
                json!(2048),
            ),
            (
                "https://openrouter.ai/api/v1",
                "vendor/model",
                Auto,
                Off,
                "/reasoning/enabled",
                json!(false),
            ),
            (
                "https://generativelanguage.googleapis.com/v1beta/openai/",
                "gemini-3-flash",
                Auto,
                Low,
                "/reasoning_effort",
                json!("low"),
            ),
            (
                "http://localhost:11434",
                "qwen3",
                Ollama,
                Off,
                "/reasoning_effort",
                json!("none"),
            ),
            (
                "http://localhost:8000",
                "custom",
                VllmTemplate,
                On,
                "/chat_template_kwargs/enable_thinking",
                json!(true),
            ),
            (
                "http://localhost:8000",
                "custom",
                ReasoningEffort,
                Low,
                "/max_tokens",
                json!(8192),
            ),
        ] {
            let client = OpenAiCompleter::new(url, "", model).unwrap();
            let body = client
                .request_body("", "system", "user", ModelThinking { level, protocol })
                .unwrap();
            assert_eq!(body.pointer(pointer), Some(&expected), "{url}");
            if url == "https://api.openai.com" {
                assert_eq!(body["max_completion_tokens"], 2000);
                assert!(body.get("max_tokens").is_none());
                assert!(body.get("temperature").is_none());
            }
        }

        let client = OpenAiCompleter::new("http://localhost", "", "custom").unwrap();
        let body = client
            .request_body(
                "",
                "system",
                "user",
                ModelThinking {
                    level: Default,
                    protocol: Auto,
                },
            )
            .unwrap();
        assert_eq!(body["max_tokens"], 2000);
        assert!(body.get("reasoning_effort").is_none());
        assert!(
            client
                .request_body(
                    "",
                    "system",
                    "user",
                    ModelThinking {
                        level: Off,
                        protocol: Auto
                    }
                )
                .is_err()
        );
        assert!(
            client
                .request_body(
                    "gpt-oss:20b",
                    "system",
                    "user",
                    ModelThinking {
                        level: Off,
                        protocol: Ollama
                    }
                )
                .is_err()
        );
        assert_eq!(
            normalize_base_url("https://generativelanguage.googleapis.com/v1beta/openai/"),
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
    }

    #[test]
    fn rejects_missing_or_truncated_completion_content() {
        use std::{
            io::{Read, Write},
            net::TcpListener,
        };
        for body in [
            r#"{"choices":[{"message":{}}]}"#,
            r#"{"choices":[{"message":{"content":"partial"},"finish_reason":"length"}]}"#,
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            let server = std::thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                let mut request = Vec::new();
                let mut byte = [0; 1];
                while !request.ends_with(b"\r\n\r\n") {
                    socket.read_exact(&mut byte).unwrap();
                    request.push(byte[0]);
                }
                let headers = String::from_utf8_lossy(&request);
                let length = headers
                    .lines()
                    .find_map(|line| {
                        let (name, value) = line.split_once(':')?;
                        name.eq_ignore_ascii_case("content-length")
                            .then(|| value.trim().parse::<usize>().unwrap())
                    })
                    .unwrap_or(0);
                let mut payload = vec![0; length];
                socket.read_exact(&mut payload).unwrap();
                write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
            });
            let client =
                OpenAiCompleter::new(&format!("http://{address}"), "key", "model").unwrap();
            let error = client
                .complete("system", "user")
                .expect_err("must reject invalid model response");
            assert!(
                error.contains("响应缺少") || error.contains("长度上限"),
                "unexpected error: {error}"
            );
            server.join().unwrap();
        }
    }
}
