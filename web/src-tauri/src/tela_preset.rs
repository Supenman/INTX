use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Deserialize, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TelaMode {
    #[default]
    Frames,
    Reference,
}

const MODEL_KEYS: &[&str] = &[
    "checkpoint",
    "text-encoder",
    "video-vae",
    "video-vae-decode",
    "audio-vae",
];
const RENDER_KEYS: &[&str] = &[
    "tokenizer",
    "quant",
    "lora",
    "dwd-adapter",
    "sampler",
    "steps",
    "knots",
    "cfg",
    "shift",
    "seed",
    "prompt-neg",
    "audio",
    "spark",
    "spark-topk",
    "spark-warmup",
    "spark-min-rows",
    "step-cache",
    "step-cache-thresh",
    "window-frames",
    "window-overlap",
    "window-rope",
    "window-blend",
    "device",
    "vram-budget",
    "encode-cache",
    "residency",
    "guide-megapixels",
    "sheet-megapixels",
    "qkv-chunk",
    "preload-codecs",
    "ref-cache",
    "ref-tokens",
    "crf",
    "pix-fmt",
];

#[derive(Default)]
pub struct Preset<'a>(Vec<(String, &'a str)>);

impl<'a> Preset<'a> {
    pub fn parse(text: &'a str) -> Result<Self, String> {
        let mut options = Vec::new();
        for (index, line) in text.trim_start_matches('\u{feff}').lines().enumerate() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let Some((key, value)) = line.split_once('=') else {
                return Err(format!("预设第 {} 行需要写成 key=value", index + 1));
            };
            let key = key.trim().replace('_', "-");
            let value = value.trim();
            if (!MODEL_KEYS.contains(&key.as_str()) && !RENDER_KEYS.contains(&key.as_str()))
                || value.is_empty()
                || value.contains('\0')
            {
                return Err(format!("预设第 {} 行不支持或缺少值：{key}", index + 1));
            }
            if key == "audio" && !["generate", "forced", "none"].contains(&value) {
                return Err(format!(
                    "预设第 {} 行的 audio 需使用 generate、forced 或 none；音频文件请从画布引用",
                    index + 1
                ));
            }
            options.push((key, value));
        }
        Ok(Self(options))
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn get(&self, key: &str) -> Option<&'a str> {
        self.values(key).next_back()
    }

    pub fn values<'b>(&'b self, key: &'b str) -> impl DoubleEndedIterator<Item = &'a str> + 'b {
        self.0
            .iter()
            .filter_map(move |(name, val)| (name == key).then_some(*val))
    }

    pub fn model(&self, key: &str, root: &Path, folder: &str) -> Option<PathBuf> {
        self.get(key).map(|value| {
            let path = Path::new(value);
            if path.is_absolute() {
                path.to_owned()
            } else if path.starts_with(folder) {
                root.join(path)
            } else {
                root.join(folder).join(path)
            }
        })
    }

    pub fn arguments(&self) -> impl Iterator<Item = String> + '_ {
        self.0
            .iter()
            .filter(|(key, _)| !MODEL_KEYS.contains(&key.as_str()) && key != "audio")
            .map(|(key, value)| format!("--{key}={value}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_presets_keep_repeated_loras_and_quantization_and_bind_model_paths() {
        let preset = Preset::parse("# H3\ncheckpoint=example.safetensors\nlora=one:0.8:branch\nlora=two:1:branch\nquant=dit=w4a8\nquant=text=int4\nvram_budget=8gb").unwrap();
        assert_eq!(
            preset.model("checkpoint", Path::new("models"), "diffusion_models"),
            Some(Path::new("models/diffusion_models/example.safetensors").to_owned())
        );
        assert_eq!(
            preset.arguments().collect::<Vec<_>>(),
            [
                "--lora=one:0.8:branch",
                "--lora=two:1:branch",
                "--quant=dit=w4a8",
                "--quant=text=int4",
                "--vram-budget=8gb"
            ]
        );
    }

    #[test]
    fn presets_cannot_replace_task_paths_or_dispatch_commands() {
        for value in [
            "out=another.mp4",
            "first-frame=other.png",
            "preset=nested.txt",
            "audio=audio.mp3",
            "capture-hessians=outside",
        ] {
            assert!(Preset::parse(value).is_err(), "{value}");
        }
    }
}
