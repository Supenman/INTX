use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::tela_preset::{Preset, TelaMode};

const BUNDLED_VERSION: &str = "v0.4.35";
const FL2VA_INT8: &str = "minimax_h3_fl2va_pruned_int8_convrot.safetensors";
const FL2VA_INT4: &str = "minimax-h3-fl2va-int4.safetensors";
const REF2VA_INT8: &str = "minimax_h3_ref2va_pruned_int8_convrot.safetensors";
const REF2VA_SFUMATO_INT8: &str = "Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors";
const REF2VA_INT4: &str = "minimax-h3-ref2va-int4.safetensors";
const TEXT_ENCODER: &str = "text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors";
const VIDEO_VAE_ENCODER: &str = "vae/minimax_h3_video_vae_fp16.safetensors";
const VIDEO_VAE: &str = "vae/minimax_h3_video_vae_int8_convrot.safetensors";
const AUDIO_VAE: &str = "vae/minimax_h3_audio_vae_fp32.safetensors";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum TelaQuantization {
    Int8,
    Int4,
    Nvfp4,
}

impl TelaQuantization {
    fn flag(self) -> &'static str {
        match self {
            Self::Int8 => "dit=int8",
            Self::Int4 => "dit=w4a8",
            Self::Nvfp4 => "dit=nvfp4",
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelaOptions {
    checkpoint: Option<PathBuf>,
    reference_checkpoint: Option<PathBuf>,
    quantization: Option<TelaQuantization>,
    text_encoder: Option<PathBuf>,
    video_vae: Option<PathBuf>,
    audio_vae: Option<PathBuf>,
    ffmpeg_dir: Option<PathBuf>,
    mode: Option<TelaMode>,
    preset: Option<String>,
    cache_dir: Option<PathBuf>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TelaFile {
    role: &'static str,
    path: PathBuf,
    problem: Option<String>,
}

#[derive(Default)]
pub struct TelaJobs(Mutex<HashSet<String>>);

#[derive(Serialize)]
pub struct TelaCheck {
    ready: bool,
    gpu: Option<String>,
    problems: Vec<String>,
    files: Vec<TelaFile>,
    arguments: Vec<String>,
    media: Option<MediaSource>,
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn command(executable: &Path) -> Command {
    let mut cmd = Command::new(executable);
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd
}

fn executable(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let binary = app
        .path()
        .resource_dir()
        .map_err(message)?
        .join("tela-runtime")
        .join("bin")
        .join("tela.exe");
    if cfg!(windows) && binary.is_file() {
        return Ok(binary);
    }
    // 本地桌面开发允许通过环境变量指定同版本的官方二进制。
    if cfg!(debug_assertions) {
        if let Some(path) = std::env::var_os("INTX_TELA_EXE").map(PathBuf::from) {
            if path.is_absolute() && path.is_file() {
                return Ok(path);
            }
        }
    }
    Err("未找到安装包内的 Tela 运行时".into())
}

fn safetensors_header(path: &Path) -> Result<serde_json::Value, String> {
    if !path.is_absolute() {
        return Err("请选择绝对路径".into());
    }
    let file = fs::File::open(path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            "找不到文件".into()
        } else {
            message(error)
        }
    })?;
    let size = file.metadata().map_err(message)?.len();
    let mut reader = std::io::BufReader::new(file);
    let mut bytes = [0; 8];
    reader
        .read_exact(&mut bytes)
        .map_err(|_| "文件缺少 Safetensors 头".to_string())?;
    let length = u64::from_le_bytes(bytes);
    // Safetensors 格式限制的头长度，仅读文件头，不读取权重。
    if length > 100_000_000 || length > size.saturating_sub(8) {
        return Err("Safetensors 文件头无效或下载未完成".into());
    }
    let header: serde_json::Value = serde_json::from_reader(reader.take(length))
        .map_err(|_| "无法解析 Safetensors 文件头".to_string())?;
    let data_size = size - 8 - length;
    let Some(tensors) = header.as_object() else {
        return Err("缺少张量信息".into());
    };
    let mut found_tensor = false;
    for (name, tensor) in tensors {
        if name == "__metadata__" {
            continue;
        }
        found_tensor = true;
        if !tensor["data_offsets"][1]
            .as_u64()
            .is_some_and(|end| end <= data_size)
        {
            return Err("张量数据不完整，请检查文件是否下载完成".into());
        }
    }
    if !found_tensor {
        return Err("缺少张量信息".into());
    }
    Ok(header)
}

fn model_files(
    models: &Path,
    options: &TelaOptions,
    preset: &Preset<'_>,
) -> (Vec<TelaFile>, TelaQuantization) {
    let mode = options.mode.unwrap_or_default();
    let (int8, int4) = match mode {
        TelaMode::Frames => (FL2VA_INT8, FL2VA_INT4),
        TelaMode::Reference => (REF2VA_INT8, REF2VA_INT4),
    };
    let int8 = models.join("diffusion_models").join(int8);
    let int4 = models.join("diffusion_models").join(int4);
    let checkpoint = preset
        .model("checkpoint", models, "diffusion_models")
        .or_else(|| match mode {
            TelaMode::Frames => options.checkpoint.clone(),
            TelaMode::Reference => options.reference_checkpoint.clone(),
        })
        .unwrap_or_else(|| {
            let mut candidates = vec![int8.clone()];
            if mode == TelaMode::Reference {
                candidates.push(models.join("diffusion_models").join(REF2VA_SFUMATO_INT8));
            }
            candidates.push(int4);
            candidates
                .into_iter()
                .find(|path| path.is_file())
                .unwrap_or(int8)
        });
    let video_vae_decoder = preset
        .model("video-vae-decode", models, "vae")
        .or_else(|| options.video_vae.clone())
        .unwrap_or_else(|| models.join(VIDEO_VAE));
    let default_encoder = models.join(VIDEO_VAE_ENCODER);
    let video_vae_encoder = preset.model("video-vae", models, "vae").unwrap_or_else(|| {
        if options.video_vae.is_none()
            && preset.get("video-vae-decode").is_none()
            && default_encoder.is_file()
        {
            default_encoder
        } else {
            video_vae_decoder.clone()
        }
    });
    let mut inferred = TelaQuantization::Int8;
    let files: Vec<TelaFile> = [
        ("checkpoint", checkpoint),
        (
            "textEncoder",
            preset
                .model("text-encoder", models, "text_encoders")
                .or_else(|| options.text_encoder.clone())
                .unwrap_or_else(|| models.join(TEXT_ENCODER)),
        ),
        ("videoVae", video_vae_decoder),
        ("videoVaeEncoder", video_vae_encoder),
        (
            "audioVae",
            preset
                .model("audio-vae", models, "vae")
                .or_else(|| options.audio_vae.clone())
                .unwrap_or_else(|| models.join(AUDIO_VAE)),
        ),
    ]
    .into_iter()
    .map(|(role, path)| {
        let problem = safetensors_header(&path)
            .and_then(|header| {
                if role != "checkpoint" {
                    return Ok(());
                }
                let root = if header.get("adaln_t_table").is_some() {
                    ""
                } else {
                    "model.diffusion_model."
                };
                if header.get(format!("{root}adaln_t_table")).is_none() {
                    return Err("未找到完整 H3 主权重所需的张量，可能选了 LoRA 或其他模型".into());
                }
                let probe = format!("{root}blocks.0.attn.qkv_proj");
                if header.get(format!("{probe}.q_weight")).is_some() {
                    inferred = TelaQuantization::Int4;
                } else if header[format!("{probe}.weight_scale")]["dtype"].as_str()
                    == Some("F8_E4M3")
                    && header.get(format!("{probe}.weight_scale_2")).is_some()
                {
                    inferred = TelaQuantization::Nvfp4;
                }
                Ok(())
            })
            .err();
        let problem = if role == "videoVae"
            && path != models.join(VIDEO_VAE)
            && preset
                .values("quant")
                .any(|value| value.starts_with("vae-video-dec="))
        {
            Some("自定义解码器路径和 quant=vae-video-dec 会冲突，Tela 会改回默认文件".into())
        } else {
            problem
        };
        TelaFile {
            role,
            path,
            problem,
        }
    })
    .collect();
    let quantization = if preset.get("checkpoint").is_none()
        && options.checkpoint.is_some()
        && mode == TelaMode::Frames
    {
        options.quantization.unwrap_or(inferred)
    } else {
        inferred
    };

    (files, quantization)
}

#[derive(Serialize)]
struct MediaSource {
    source: &'static str,
    directory: Option<PathBuf>,
}

struct MediaTools {
    location: MediaSource,
    path: Option<std::ffi::OsString>,
}

impl MediaTools {
    fn apply(&self, command: &mut Command) {
        if let Some(path) = &self.path {
            command.env("PATH", path);
        }
    }

    fn ffprobe(&self) -> PathBuf {
        self.location.directory.as_ref().map_or_else(
            || PathBuf::from("ffprobe"),
            |directory| directory.join("ffprobe.exe"),
        )
    }
}

fn missing_media_tools(directory: &Path) -> Vec<&'static str> {
    ["ffmpeg.exe", "ffprobe.exe"]
        .into_iter()
        .filter(|tool| !directory.join(tool).is_file())
        .collect()
}

fn media_tools(binary: Option<&Path>, options: &TelaOptions) -> Result<MediaTools, String> {
    let (source, directory) = if let Some(directory) = &options.ffmpeg_dir {
        if !directory.is_absolute() || !directory.is_dir() {
            return Err("自定义 FFmpeg 工具目录不存在".into());
        }
        let missing = missing_media_tools(directory);
        if !missing.is_empty() {
            return Err(format!("自定义 FFmpeg 工具目录缺少 {}", missing.join("、")));
        }
        ("custom", Some(directory.clone()))
    } else {
        let bundled = binary
            .and_then(Path::parent)
            .and_then(Path::parent)
            .map(|root| root.join("ffmpeg").join("bin"))
            .filter(|directory| missing_media_tools(directory).is_empty());
        if bundled.is_some() {
            ("bundled", bundled)
        } else {
            ("system", None)
        }
    };
    let path = directory
        .as_ref()
        .map(|directory| {
            let inherited = std::env::var_os("PATH").unwrap_or_default();
            std::env::join_paths(
                std::iter::once(directory.clone()).chain(std::env::split_paths(&inherited)),
            )
            .map_err(message)
        })
        .transpose()?;
    Ok(MediaTools {
        location: MediaSource { source, directory },
        path,
    })
}

fn preset_problems(models: &Path, options: &TelaOptions, preset: &Preset<'_>) -> Vec<String> {
    let mut problems = Vec::new();
    if let Some(dir) = &options.cache_dir {
        if !dir.is_absolute() || !dir.is_dir() {
            problems.push(format!("Tela 缓存目录不存在：{}", dir.display()));
        }
    }
    let tokenizer = preset
        .get("tokenizer")
        .map(|value| ("Tokenizer", models.join("text_encoders").join(value)));
    let adapter = preset
        .get("dwd-adapter")
        .filter(|value| !["off", "none"].contains(value))
        .map(|value| {
            let checkpoint_folder = models.join("diffusion_models").join(value);
            (
                "DWD 适配器",
                if checkpoint_folder.is_file() {
                    checkpoint_folder
                } else {
                    models.join("loras").join(value)
                },
            )
        });
    let loras = preset.values("lora").collect::<Vec<_>>();
    let last_reset = loras
        .iter()
        .rposition(|value| ["off", "none"].contains(value));
    let loras = loras
        .into_iter()
        .skip(last_reset.map_or(0, |pos| pos + 1))
        .map(|value| {
            let start = value.rfind(['/', '\\']).map_or(0, |pos| pos + 1);
            let end = value[start..]
                .find(':')
                .map_or(value.len(), |pos| start + pos);
            ("LoRA", models.join("loras").join(&value[..end]))
        });
    for (label, file) in tokenizer.into_iter().chain(adapter).chain(loras) {
        if !file.is_file() {
            problems.push(format!("找不到 {label}：{}", file.display()));
        }
    }
    problems
}

#[tauri::command]
pub async fn check_tela(
    app: tauri::AppHandle,
    models: String,
    options: Option<TelaOptions>,
) -> Result<TelaCheck, String> {
    let binary = executable(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let models = Path::new(&models);
        let options = options.unwrap_or_default();
        let mut problems = Vec::new();
        let preset =
            Preset::parse(options.preset.as_deref().unwrap_or_default()).unwrap_or_else(|error| {
                problems.push(error);
                Preset::default()
            });
        let (files, _) = model_files(models, &options, &preset);
        problems.extend(preset_problems(models, &options, &preset));
        if !models.is_absolute() || !models.is_dir() {
            problems.push("模型目录不存在，请重新选择".into());
        }
        let media = media_tools(binary.as_deref().ok(), &options);
        if let Err(ref error) = media {
            problems.push(error.clone());
        }
        let mut gpu = None;
        match binary {
            Ok(binary) => {
                let mut doctor = command(&binary);
                doctor.arg("doctor");
                if let Ok(tools) = &media {
                    tools.apply(&mut doctor);
                }
                if let Some(device) = preset.get("device") {
                    doctor.arg(format!("--device={device}"));
                }
                if let Some(path) = &options.cache_dir {
                    doctor.env("TELA_CACHE", path);
                }
                let report = doctor
                    .arg("--json")
                    .arg("--models")
                    .arg(models)
                    .output()
                    .map_err(message)
                    .and_then(|output| {
                        serde_json::from_slice::<serde_json::Value>(&output.stdout)
                            .map_err(|_| "Tela 无法完成设备检测，请检查 NVIDIA 驱动和运行时".into())
                    });
                match report {
                    Ok(report) => {
                        if report["gpu"]["ok"].as_bool() == Some(true) {
                            gpu = report["gpu"]["name"].as_str().map(str::to_owned);
                        } else {
                            problems.push("Tela 未检测到可用的 NVIDIA CUDA 设备".into());
                        }
                        if let Ok(tools) = &media {
                            let source = match tools.location.source {
                                "bundled" => "Tela 内置目录",
                                "custom" => "自定义目录",
                                _ => "系统 PATH",
                            };
                            for tool in ["ffmpeg", "ffprobe"] {
                                if report["media"][tool].as_bool() != Some(true) {
                                    problems.push(format!("{source}中的 {tool} 无法运行"));
                                }
                            }
                        }
                    }
                    Err(error) => problems.push(error),
                }
            }
            Err(error) => problems.push(error),
        }
        Ok(TelaCheck {
            ready: models.is_absolute()
                && problems.is_empty()
                && files.iter().all(|file| file.problem.is_none()),
            gpu,
            problems,
            files,
            media: media.ok().map(|tools| tools.location),
            arguments: preset
                .arguments()
                .chain(preset.get("audio").map(|mode| format!("--audio={mode}")))
                .collect(),
        })
    })
    .await
    .map_err(message)?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelaRequest {
    id: String,
    models: PathBuf,
    #[serde(default)]
    options: TelaOptions,
    prompt: String,
    media: Vec<TelaMedia>,
    width: u32,
    height: u32,
    frames: u32,
    audio: bool,
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum MediaKind {
    Image,
    Video,
    Audio,
}

#[derive(Deserialize)]
struct TelaMedia {
    kind: MediaKind,
    extension: String,
    bytes: Vec<u8>,
}

impl TelaMedia {
    fn extension(&self) -> Result<&str, String> {
        if self.kind == MediaKind::Image {
            return image_extension(&self.bytes);
        }
        let supported: &[&str] = match self.kind {
            MediaKind::Video => &["mp4", "mov", "mkv", "webm", "avi"],
            MediaKind::Audio => &["wav", "mp3", "flac", "ogg", "m4a"],
            MediaKind::Image => unreachable!(),
        };
        if self.bytes.is_empty() || !supported.contains(&self.extension.as_str()) {
            return Err(format!("Tela 当前不支持参考素材格式 {}", self.extension));
        }
        Ok(&self.extension)
    }
}

fn validate_media(mode: TelaMode, media: &[TelaMedia]) -> Result<(), String> {
    match mode {
        TelaMode::Frames
            if media.len() > 2 || media.iter().any(|item| item.kind != MediaKind::Image) =>
        {
            return Err("FL2VA 支持纯文本或最多两张首尾帧图片".into())
        }
        TelaMode::Reference if media.is_empty() => return Err("Ref2VA 需要参考素材".into()),
        _ => {}
    }
    for kind in [MediaKind::Video, MediaKind::Audio] {
        if media.iter().filter(|item| item.kind == kind).count() > 1 {
            return Err("单次生成支持一条参考视频和一条参考音频".into());
        }
    }
    for item in media {
        item.extension()?;
    }
    Ok(())
}

fn job_dir(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    if id.is_empty()
        || !id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    {
        return Err("无效的 Tela 任务号".into());
    }
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(message)?
        .join("tela-jobs")
        .join(id))
}

fn image_extension(bytes: &[u8]) -> Result<&'static str, String> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok("png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Ok("jpg")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Ok("webp")
    } else {
        Err("Tela 首尾帧需要 PNG、JPEG 或 WebP 图片".into())
    }
}

fn render(
    binary: &Path,
    dir: &Path,
    request: TelaRequest,
    files: Vec<TelaFile>,
    quantization: TelaQuantization,
    media: MediaTools,
) -> Result<(), String> {
    let mut renderer = command(binary);
    media.apply(&mut renderer);
    let mut files = files.into_iter().map(|file| file.path);
    let [Some(checkpoint), Some(text_encoder), Some(video_vae), Some(video_encoder), Some(audio_vae)] = [
        files.next(),
        files.next(),
        files.next(),
        files.next(),
        files.next(),
    ] else {
        return Err("Tela 模型配置不完整".into());
    };
    let preset = Preset::parse(request.options.preset.as_deref().unwrap_or_default())?;
    let mode = request.options.mode.unwrap_or_default();
    if let Some(path) = &request.options.cache_dir {
        renderer.env("TELA_CACHE", path);
    }
    let audio_mode = preset
        .get("audio")
        .unwrap_or(if request.audio { "generate" } else { "none" });
    let inputs = dir.join("inputs");
    fs::create_dir(&inputs).map_err(message)?;
    fs::write(inputs.join("prompt.txt"), &request.prompt).map_err(message)?;
    let output = dir.join("render.mp4");
    let stderr = fs::File::create(dir.join("render.log")).map_err(message)?;
    renderer
        .arg("render")
        .arg("--models")
        .arg(&request.models)
        .arg("--checkpoint")
        .arg(checkpoint)
        .arg("--text-encoder")
        .arg(text_encoder)
        .arg("--video-vae")
        .arg(video_encoder)
        .arg("--video-vae-decode")
        .arg(&video_vae)
        .arg("--audio-vae")
        .arg(audio_vae)
        .args(["--quant", quantization.flag()]);
    if preset.is_empty() && mode == TelaMode::Frames {
        renderer.args(["--lora", "none", "--sampler", "euler", "--cfg", "1.0", "--shift", "6/3"])
        .args(["--knots", "1.0,0.986,0.972,0.957,0.940,0.923,0.905,0.885,0.864,0.842,0.819,0.794,0.769,0.741,0.711,0.681,0.648,0.612,0.575,0.532,0.486,0.435,0.390,0.282,0.175,0.0"]);
    }
    renderer
        .args(preset.arguments())
        .arg("--size")
        .arg(format!("{}x{}", request.width, request.height))
        .arg("--frames")
        .arg(request.frames.to_string())
        .args(["--audio", audio_mode]);
    for (index, item) in request.media.into_iter().enumerate() {
        let path = inputs.join(format!("ref-{index}.{}", item.extension()?));
        fs::write(&path, item.bytes).map_err(message)?;
        let flag = match (mode, index) {
            (TelaMode::Frames, 0) => "--first-frame",
            (TelaMode::Frames, _) => "--last-frame",
            (TelaMode::Reference, _) => "--ref",
        };
        renderer.arg(flag).arg(path);
    }
    renderer
        .args(["--prompt", "@inputs/prompt.txt", "-o"])
        .arg(&output)
        .current_dir(dir);
    let arguments: Vec<_> = renderer
        .get_args()
        .map(|arg| arg.to_string_lossy())
        .collect();
    let snapshot = serde_json::json!({
        "mode": mode,
        "arguments": arguments,
        "bundledTelaVersion": BUNDLED_VERSION,
        "cacheDir": request.options.cache_dir,
        "ffmpegDir": &media.location.directory,
        "ffmpegSource": media.location.source,
    });
    fs::write(
        dir.join("settings.json"),
        serde_json::to_vec_pretty(&snapshot).map_err(message)?,
    )
    .map_err(message)?;
    let status = renderer
        .stdout(Stdio::null())
        .stderr(stderr)
        .status()
        .map_err(message)?;
    if !status.success() {
        return Err(format!(
            "Tela 渲染失败（{status}）。日志位于 {}",
            dir.join("render.log").display()
        ));
    }
    let probe = command(&media.ffprobe())
        .args(["-v", "error", "-show_streams", "-of", "json"])
        .arg(&output)
        .output()
        .map_err(message)?;
    let streams: serde_json::Value = serde_json::from_slice(&probe.stdout).map_err(message)?;
    let has_stream = |kind: &str| {
        streams["streams"].as_array().is_some_and(|values| {
            values
                .iter()
                .any(|stream| stream["codec_type"].as_str() == Some(kind))
        })
    };
    if !probe.status.success()
        || !has_stream("video")
        || (audio_mode != "none" && !has_stream("audio"))
    {
        return Err("Tela 输出缺少可读取的视频或音频轨道".into());
    }
    fs::rename(output, dir.join("result.mp4")).map_err(message)
}

#[tauri::command]
pub async fn submit_tela(app: tauri::AppHandle, request: TelaRequest) -> Result<(), String> {
    let dir = job_dir(&app, &request.id)?;
    let state = app.state::<TelaJobs>();
    let mut active = state.0.lock().map_err(message)?;
    if dir.is_dir() {
        return Ok(());
    }
    let binary = executable(&app)?;
    if !request.models.is_absolute() || !request.models.is_dir() {
        return Err("请先配置 Tela 模型目录".into());
    }
    let preset = Preset::parse(request.options.preset.as_deref().unwrap_or_default())?;
    if preset.get("audio") == Some("forced")
        && !request
            .media
            .iter()
            .any(|item| item.kind != MediaKind::Image)
    {
        return Err("audio=forced 需要参考视频或音频".into());
    }
    if let Some(problem) = preset_problems(&request.models, &request.options, &preset)
        .into_iter()
        .next()
    {
        return Err(problem);
    }
    let (files, quantization) = model_files(&request.models, &request.options, &preset);
    if let Some(file) = files.iter().find(|f| f.problem.is_some()) {
        return Err(format!(
            "{}：{}",
            file.path.display(),
            file.problem.as_deref().unwrap_or_default()
        ));
    }
    let media = media_tools(Some(&binary), &request.options)?;
    validate_media(request.options.mode.unwrap_or_default(), &request.media)?;
    if request.width == 0
        || request.height == 0
        || request.width % 32 != 0
        || request.height % 32 != 0
        || request.frames < 5
        || (request.frames - 5) % 17 != 0
    {
        return Err("Tela 视频尺寸须为 32 的倍数，帧数须为 17k+5".into());
    }
    fs::create_dir_all(dir.parent().ok_or("无效的任务目录")?).map_err(message)?;
    fs::create_dir(&dir).map_err(message)?;
    let id = request.id.clone();
    active.insert(id.clone());
    drop(active);
    drop(state);
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = render(&binary, &dir, request, files, quantization, media) {
            let _ = fs::write(dir.join("error.txt"), error);
        }
        let _ = fs::remove_dir_all(dir.join("inputs"));
        let _ = fs::remove_file(dir.join("render.mp4"));
        if let Ok(mut active) = app.state::<TelaJobs>().0.lock() {
            active.remove(&id);
        };
    });
    Ok(())
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum TelaStatus {
    Pending,
    Completed,
    Failed { error: String },
}

#[tauri::command]
pub fn poll_tela(app: tauri::AppHandle, id: String) -> Result<TelaStatus, String> {
    let dir = job_dir(&app, &id)?;
    let state = app.state::<TelaJobs>();
    let active = state.0.lock().map_err(message)?;
    if active.contains(&id) {
        return Ok(TelaStatus::Pending);
    }
    if dir.join("result.mp4").is_file() {
        return Ok(TelaStatus::Completed);
    }
    let error = fs::read_to_string(dir.join("error.txt"))
        .unwrap_or_else(|_| "Tela 任务已中断，未找到已完成的成片".into());
    Ok(TelaStatus::Failed { error })
}

#[tauri::command]
pub async fn read_tela_video(
    app: tauri::AppHandle,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    let file = job_dir(&app, &id)?.join("result.mp4");
    tauri::async_runtime::spawn_blocking(move || {
        fs::read(file)
            .map(tauri::ipc::Response::new)
            .map_err(message)
    })
    .await
    .map_err(message)?
}

#[tauri::command]
pub async fn read_tela_settings(app: tauri::AppHandle, id: String) -> Result<String, String> {
    let file = job_dir(&app, &id)?.join("settings.json");
    tauri::async_runtime::spawn_blocking(move || {
        fs::read_to_string(file).map_err(|error| match error.kind() {
            std::io::ErrorKind::NotFound => "这条任务暂无 Tela 渲染参数记录".into(),
            _ => message(error),
        })
    })
    .await
    .map_err(message)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_tools_prefer_custom_then_bundled_then_system() {
        let dir = std::env::temp_dir().join(format!("intx-tela-media-{}", std::process::id()));
        let binary = dir.join("bin").join("tela.exe");
        let bundled = dir.join("ffmpeg").join("bin");
        let custom = dir.join("custom");
        fs::create_dir_all(&bundled).unwrap();
        fs::create_dir_all(&custom).unwrap();

        let system = media_tools(Some(&binary), &TelaOptions::default()).unwrap();
        assert_eq!(system.location.source, "system");
        assert_eq!(system.ffprobe(), PathBuf::from("ffprobe"));

        for root in [&bundled, &custom] {
            for tool in ["ffmpeg.exe", "ffprobe.exe"] {
                fs::write(root.join(tool), []).unwrap();
            }
        }
        let built_in = media_tools(Some(&binary), &TelaOptions::default()).unwrap();
        assert_eq!(built_in.location.source, "bundled");
        assert_eq!(built_in.ffprobe(), bundled.join("ffprobe.exe"));
        assert_eq!(
            std::env::split_paths(&built_in.path.unwrap()).next(),
            Some(bundled)
        );

        let options = TelaOptions {
            ffmpeg_dir: Some(custom.clone()),
            ..Default::default()
        };
        let selected = media_tools(Some(&binary), &options).unwrap();
        assert_eq!(selected.location.source, "custom");
        assert_eq!(selected.ffprobe(), custom.join("ffprobe.exe"));
        fs::remove_file(custom.join("ffprobe.exe")).unwrap();
        assert!(media_tools(Some(&binary), &options)
            .err()
            .unwrap()
            .contains("ffprobe.exe"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn renamed_checkpoint_keeps_its_quantization_and_truncated_files_are_reported() {
        let dir = std::env::temp_dir().join(format!("intx-tela-models-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let write_tensor_file = |name: &str, keys: &[&str]| {
            let path = dir.join(name);
            let header: serde_json::Map<String, serde_json::Value> = keys
                .iter()
                .map(|key| {
                    (
                        (*key).into(),
                        serde_json::json!({
                            "dtype": "U8", "shape": [1], "data_offsets": [0, 1]
                        }),
                    )
                })
                .collect();
            let header = serde_json::to_vec(&header).unwrap();
            let mut bytes = (header.len() as u64).to_le_bytes().to_vec();
            bytes.extend(header);
            bytes.push(0);
            fs::write(&path, bytes).unwrap();
            path
        };
        let checkpoint = write_tensor_file(
            "renamed.safetensors",
            &[
                "model.diffusion_model.adaln_t_table",
                "model.diffusion_model.blocks.0.attn.qkv_proj.q_weight",
            ],
        );
        let vae = write_tensor_file("renamed-vae.safetensors", &["encoder.weight"]);
        let invalid = dir.join("incomplete.safetensors");
        fs::write(&invalid, [0_u8; 4]).unwrap();
        let reference = write_tensor_file("renamed-reference.safetensors", &["adaln_t_table"]);
        let mut options = TelaOptions {
            checkpoint: Some(checkpoint.clone()),
            reference_checkpoint: Some(reference.clone()),
            video_vae: Some(vae),
            audio_vae: Some(invalid),
            ..Default::default()
        };
        let (files, quantization) = model_files(&dir, &options, &Preset::default());
        assert_eq!(quantization.flag(), "dit=w4a8");
        assert_eq!(files[0].path, checkpoint);
        assert!(files[0].problem.is_none());
        assert_eq!(files[1].problem.as_deref(), Some("找不到文件"));
        assert!(files[2].problem.is_none());
        assert!(files[3].problem.is_none());
        assert_eq!(files[4].problem.as_deref(), Some("文件缺少 Safetensors 头"));
        options.mode = Some(TelaMode::Reference);
        let (ref_files, ref_quantization) = model_files(&dir, &options, &Preset::default());
        assert_eq!(ref_files[0].path, reference);
        assert!(ref_files[0].problem.is_none());
        assert_eq!(ref_quantization.flag(), "dit=int8");
        fs::remove_dir_all(dir).unwrap();
    }
}
