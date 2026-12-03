use serde::{Deserialize, Serialize};

use super::model::{
    GlossaryEntry, ModelThinking, SubtitleBurnMode, SubtitleFormat, SubtitleOutputLocation,
    SubtitleProcessingMode, TaskRuntimeOptions,
};

pub const DEFAULT_ASR_ENGINE: &str = "sensevoice";
pub const DEFAULT_ORIGINAL_SUBTITLE_COLOR: &str = "#FFFFFF";
pub const DEFAULT_TRANSLATED_SUBTITLE_COLOR: &str = "#FFFF00";
pub const LEGACY_LLM_SERVICE_ID: &str = "legacy";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LlmServiceConfig {
    pub id: String,
    pub name: String,
    pub llm_base_url: String,
    pub translate_model: String,
    pub polish_model: String,
    #[serde(default)]
    pub translate_thinking: ModelThinking,
    #[serde(default)]
    pub polish_thinking: ModelThinking,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ModelRoute {
    pub service_id: String,
    pub model: String,
    pub thinking: ModelThinking,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AppSettings {
    pub asr_engine: String,
    pub llm_services: Vec<LlmServiceConfig>,
    pub selected_llm_service_id: String,
    #[serde(default)]
    pub translate_route: Option<ModelRoute>,
    #[serde(default)]
    pub polish_route: Option<ModelRoute>,
    pub llm_base_url: String,
    pub translate_model: String,
    pub polish_model: String,
    pub source_language: String,
    pub target_language: String,
    #[serde(default)]
    pub output_format: SubtitleFormat,
    pub subtitle_output_location: SubtitleOutputLocation,
    pub polish_transcript: bool,
    pub glossary: Vec<GlossaryEntry>,
    pub original_subtitle_color: String,
    pub translated_subtitle_color: String,
    pub download_proxy: String,
    pub download_cookie_browser: String,
    pub mock_asr: bool,
    pub mock_llm: bool,
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default)]
    pub developer_mode: bool,
}

pub static DEFAULT_APP_SETTINGS: std::sync::LazyLock<AppSettings> =
    std::sync::LazyLock::new(|| AppSettings {
        asr_engine: DEFAULT_ASR_ENGINE.to_string(),
        llm_services: vec![LlmServiceConfig {
            id: LEGACY_LLM_SERVICE_ID.to_string(),
            name: "默认服务".to_string(),
            llm_base_url: String::new(),
            translate_model: String::new(),
            polish_model: String::new(),
            translate_thinking: ModelThinking::default(),
            polish_thinking: ModelThinking::default(),
        }],
        selected_llm_service_id: LEGACY_LLM_SERVICE_ID.to_string(),
        translate_route: None,
        polish_route: None,
        llm_base_url: String::new(),
        translate_model: String::new(),
        polish_model: String::new(),
        source_language: "auto".to_string(),
        target_language: "zh".to_string(),
        output_format: SubtitleFormat::Srt,
        subtitle_output_location: SubtitleOutputLocation::OutputSubdirectory,
        polish_transcript: true,
        glossary: Vec::new(),
        original_subtitle_color: DEFAULT_ORIGINAL_SUBTITLE_COLOR.to_string(),
        translated_subtitle_color: DEFAULT_TRANSLATED_SUBTITLE_COLOR.to_string(),
        download_proxy: String::new(),
        download_cookie_browser: "auto".to_string(),
        mock_asr: false,
        mock_llm: false,
        onboarding_completed: false,
        developer_mode: false,
    });

impl Default for AppSettings {
    fn default() -> Self {
        DEFAULT_APP_SETTINGS.clone()
    }
}

impl AppSettings {
    pub fn selected_service(&self) -> Option<&LlmServiceConfig> {
        self.llm_services
            .iter()
            .find(|service| service.id == self.selected_llm_service_id)
    }

    pub fn service(&self, id: &str) -> Option<&LlmServiceConfig> {
        self.llm_services.iter().find(|service| service.id == id)
    }

    pub fn route_endpoint(&self, route: &ModelRoute) -> &str {
        if route.service_id == self.selected_llm_service_id {
            &self.llm_base_url
        } else {
            self.service(&route.service_id)
                .map(|service| service.llm_base_url.as_str())
                .unwrap_or_default()
        }
    }

    pub fn legacy_translate_route(&self) -> ModelRoute {
        ModelRoute {
            service_id: self.selected_llm_service_id.clone(),
            model: self.translate_model.clone(),
            thinking: self
                .selected_service()
                .map(|s| s.translate_thinking)
                .unwrap_or_default(),
        }
    }

    pub fn to_runtime(
        &self,
        processing: SubtitleProcessingMode,
        burn: bool,
        burn_mode: SubtitleBurnMode,
    ) -> TaskRuntimeOptions {
        let translate = self
            .translate_route
            .clone()
            .unwrap_or_else(|| self.legacy_translate_route());
        let translate_endpoint = self.route_endpoint(&translate);
        let legacy_polish = ModelRoute {
            service_id: translate.service_id.clone(),
            model: self.polish_model.clone(),
            thinking: self
                .selected_service()
                .map(|s| s.polish_thinking)
                .unwrap_or_default(),
        };
        let polish = self.polish_route.as_ref().unwrap_or_else(|| {
            if self.translate_route.is_some() {
                &translate
            } else {
                &legacy_polish
            }
        });
        let same_service = polish.service_id == translate.service_id;
        let polish_model = if same_service && polish.model.trim().is_empty() {
            translate.model.clone()
        } else {
            polish.model.clone()
        };
        TaskRuntimeOptions {
            llm_service_id: Some(translate.service_id.clone()),
            llm_base_url: translate_endpoint.to_owned(),
            polish_service_id: (!same_service).then(|| polish.service_id.clone()),
            polish_base_url: (!same_service).then(|| self.route_endpoint(polish).to_owned()),
            translate_model: translate.model.clone(),
            polish_model,
            translate_thinking: translate.thinking,
            polish_thinking: polish.thinking,
            glossary: self.glossary.clone(),
            asr_engine: self.asr_engine.clone(),
            burn_subtitles: burn,
            burn_subtitle_mode: burn_mode,
            subtitle_processing_mode: processing,
            output_format: self.output_format,
            subtitle_output_location: self.subtitle_output_location,
            polish_transcript: self.polish_transcript,
            original_subtitle_color: self.original_subtitle_color.clone(),
            translated_subtitle_color: self.translated_subtitle_color.clone(),
            download_proxy: self.download_proxy.clone(),
            download_cookie_browser: self.download_cookie_browser.clone(),
        }
    }
}

pub fn parse_settings_json(raw: &str) -> AppSettings {
    let settings: AppSettings = serde_json::from_str(raw).unwrap_or_default();
    settings.with_model_routes()
}

impl AppSettings {
    pub fn with_model_routes(mut self) -> Self {
        if let Some(service) = self
            .llm_services
            .iter_mut()
            .find(|service| service.id == self.selected_llm_service_id)
        {
            service.llm_base_url = self.llm_base_url.clone();
        }
        if self.translate_route.is_none() {
            let translate = self.legacy_translate_route();
            let polish_thinking = self
                .selected_service()
                .map(|s| s.polish_thinking)
                .unwrap_or_default();
            if self.polish_route.is_none()
                && (!self.polish_model.trim().is_empty() || polish_thinking != translate.thinking)
            {
                self.polish_route = Some(ModelRoute {
                    service_id: translate.service_id.clone(),
                    model: if self.polish_model.trim().is_empty() {
                        translate.model.clone()
                    } else {
                        self.polish_model.clone()
                    },
                    thinking: polish_thinking,
                });
            }
            self.translate_route = Some(translate);
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::model::ThinkingLevel;

    #[test]
    fn migrates_legacy_models_and_preserves_an_explicit_inherit_choice() {
        let mut old = AppSettings {
            llm_base_url: "http://localhost:11434/v1".into(),
            translate_model: "translator".into(),
            polish_model: "editor".into(),
            ..AppSettings::default()
        };
        old.llm_services[0].translate_thinking.level = ThinkingLevel::Off;
        old.llm_services[0].polish_thinking.level = ThinkingLevel::Low;
        let mut raw = serde_json::to_value(&old).unwrap();
        let raw_object = raw.as_object_mut().unwrap();
        raw_object.remove("translate_route");
        raw_object.remove("polish_route");

        let mut settings = parse_settings_json(&raw.to_string());
        let translate = settings.translate_route.as_ref().unwrap();
        let polish = settings.polish_route.as_ref().unwrap();
        assert_eq!(translate.model, "translator");
        assert_eq!(translate.thinking.level, ThinkingLevel::Off);
        assert_eq!(polish.model, "editor");
        assert_eq!(polish.thinking.level, ThinkingLevel::Low);
        assert_eq!(
            settings.selected_service().unwrap().llm_base_url,
            old.llm_base_url
        );

        settings.polish_route = None;
        let reopened = parse_settings_json(&serde_json::to_string(&settings).unwrap());
        assert!(reopened.polish_route.is_none());
        let runtime = reopened.to_runtime(
            SubtitleProcessingMode::Translate,
            false,
            SubtitleBurnMode::Original,
        );
        assert_eq!(runtime.polish_model, "translator");
        assert_eq!(runtime.polish_thinking.level, ThinkingLevel::Off);
    }
}
