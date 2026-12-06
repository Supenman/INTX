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

const FL2VA_INT8: &str = "minimax_h3_fl2va_pruned_int8_convrot.safetensors";
const FL2VA_INT4: &str = "minimax-h3-fl2va-int4.safetensors";
const TEXT_ENCODER: &str = "text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors";
const VIDEO_VAE: &str = "vae/minimax_h3_video_vae_int8_convrot.safetensors";
const AUDIO_VAE: &str = "vae/minimax_h3_audio_vae_fp32.safetensors";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum TelaQuantization {
    Int8,
    Int4,
}

impl TelaQuantization {
    fn flag(self) -> &'static str {
        match self {
            Self::Int8 => "dit=int8",
            Self::Int4 => "dit=w4a8",
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelaOptions {
    checkpoint: Option<PathBuf>,
    quantization: Option<TelaQuantization>,
    text_encoder: Option<PathBuf>,
    video_vae: Option<PathBuf>,
    audio_vae: Option<PathBuf>,
    ffmpeg_dir: Option<PathBuf>,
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

fn model_files(models: &Path, options: &TelaOptions) -> (Vec<TelaFile>, TelaQuantization) {
    let int8 = models.join("diffusion_models").join(FL2VA_INT8);
    let int4 = models.join("diffusion_models").join(FL2VA_INT4);
    let checkpoint = options.checkpoint.clone().unwrap_or_else(|| {
        if !int8.is_file() && int4.is_file() {
            int4
        } else {
            int8
        }
    });
    let mut inferred = TelaQuantization::Int8;
    let files = [
        ("checkpoint", checkpoint),
        (
            "textEncoder",
            options
                .text_encoder
                .clone()
                .unwrap_or_else(|| models.join(TEXT_ENCODER)),
        ),
        (
            "videoVae",
            options
                .video_vae
                .clone()
                .unwrap_or_else(|| models.join(VIDEO_VAE)),
        ),
        (
            "audioVae",
            options
                .audio_vae
                .clone()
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
                    return Err(
                        "检测到 NVFP4，本地 Tela 当前预设支持 INT8 ConvRot 和 Sfumato INT4".into(),
                    );
                }
                Ok(())
            })
            .err();
        TelaFile {
            role,
            path,
            problem,
        }
    })
    .collect();
    let quantization = if options.checkpoint.is_some() {
        options.quantization.unwrap_or(inferred)
    } else {
        inferred
    };

    (files, quantization)
}

fn media_path(options: &TelaOptions) -> Result<Option<std::ffi::OsString>, String> {
    let Some(directory) = options.ffmpeg_dir.as_ref() else {
        return Ok(None);
    };
    if !directory.is_absolute() || !directory.is_dir() {
        return Err("FFmpeg 工具目录不存在".into());
    }
    let missing: Vec<_> = ["ffmpeg.exe", "ffprobe.exe"]
        .into_iter()
        .filter(|tool| !directory.join(tool).is_file())
        .collect();
    if !missing.is_empty() {
        return Err(format!("所选 FFmpeg 工具目录缺少 {}", missing.join("、")));
    }
    let inherited = std::env::var_os("PATH").unwrap_or_default();
    std::env::join_paths(
        std::iter::once(directory.clone()).chain(std::env::split_paths(&inherited)),
    )
    .map(Some)
    .map_err(message)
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
        let (files, _) = model_files(models, &options);
        let mut problems = Vec::new();
        if !models.is_absolute() || !models.is_dir() {
            problems.push("模型目录不存在，请重新选择".into());
        }
        let media_path = media_path(&options);
        if let Err(ref error) = media_path {
            problems.push(error.clone());
        }
        let mut gpu = None;
        match binary {
            Ok(binary) => {
                let mut doctor = command(&binary);
                if let Ok(Some(path)) = media_path {
                    doctor.env("PATH", path);
                }
                let report = doctor
                    .arg("doctor")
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
                        for tool in ["ffmpeg", "ffprobe"] {
                            if report["media"][tool].as_bool() != Some(true) {
                                problems.push(format!(
                                    "找不到 {tool}。请选择工具目录，或检查系统 PATH"
                                ));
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
    first_frame: Vec<u8>,
    last_frame: Vec<u8>,
    width: u32,
    height: u32,
    frames: u32,
    audio: bool,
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
    media_path: Option<std::ffi::OsString>,
) -> Result<(), String> {
    let separate_encoder = request
        .models
        .join("vae/minimax_h3_video_vae_fp16.safetensors");
    let mut renderer = command(binary);
    if let Some(path) = media_path {
        renderer.env("PATH", path);
    }
    let mut files = files.into_iter().map(|file| file.path);
    let [Some(checkpoint), Some(text_encoder), Some(video_vae), Some(audio_vae)] =
        [files.next(), files.next(), files.next(), files.next()]
    else {
        return Err("Tela 模型配置不完整".into());
    };
    let video_encoder = if request.options.video_vae.is_none() && separate_encoder.is_file() {
        &separate_encoder
    } else {
        &video_vae
    };
    let first = dir.join(format!("first.{}", image_extension(&request.first_frame)?));
    let last = dir.join(format!("last.{}", image_extension(&request.last_frame)?));
    let prompt = dir.join("prompt.txt");
    let output = dir.join("render.mp4");
    fs::write(&first, request.first_frame).map_err(message)?;
    fs::write(&last, request.last_frame).map_err(message)?;
    fs::write(&prompt, request.prompt).map_err(message)?;
    let stderr = fs::File::create(dir.join("render.log")).map_err(message)?;
    let status = renderer.arg("render")
        .arg("--models").arg(request.models)
        .arg("--checkpoint").arg(checkpoint)
        .arg("--text-encoder").arg(text_encoder)
        .arg("--video-vae").arg(video_encoder)
        .arg("--video-vae-decode").arg(&video_vae)
        .arg("--audio-vae").arg(audio_vae)
        .args(["--quant", quantization.flag(), "--lora", "none"])
        .args(["--sampler", "euler", "--cfg", "1.0", "--shift", "6/3"])
        .args(["--knots", "1.0,0.986,0.972,0.957,0.940,0.923,0.905,0.885,0.864,0.842,0.819,0.794,0.769,0.741,0.711,0.681,0.648,0.612,0.575,0.532,0.486,0.435,0.390,0.282,0.175,0.0"])
        .arg("--size").arg(format!("{}x{}", request.width, request.height))
        .arg("--frames").arg(request.frames.to_string())
        .args(["--audio", if request.audio { "generate" } else { "none" }])
        .arg("--first-frame").arg(&first).arg("--last-frame").arg(&last)
        .arg("--prompt").arg("@prompt.txt").arg("-o").arg(&output)
        .current_dir(dir).stdout(Stdio::null()).stderr(stderr)
        .status().map_err(message)?;
    if !status.success() {
        return Err(format!(
            "Tela 渲染失败（{status}）。日志位于 {}",
            dir.join("render.log").display()
        ));
    }
    let ffprobe = request
        .options
        .ffmpeg_dir
        .map(|dir| dir.join("ffprobe.exe"))
        .unwrap_or_else(|| PathBuf::from("ffprobe"));
    let probe = command(&ffprobe)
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
    if !probe.status.success() || !has_stream("video") || (request.audio && !has_stream("audio")) {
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
    let (files, quantization) = model_files(&request.models, &request.options);
    if let Some(file) = files.iter().find(|f| f.problem.is_some()) {
        return Err(format!(
            "{}：{}",
            file.path.display(),
            file.problem.as_deref().unwrap_or_default()
        ));
    }
    let media_path = media_path(&request.options)?;
    image_extension(&request.first_frame)?;
    image_extension(&request.last_frame)?;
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
        if let Err(error) = render(&binary, &dir, request, files, quantization, media_path) {
            let _ = fs::write(dir.join("error.txt"), error);
        }
        for file in [
            "first.png",
            "first.jpg",
            "first.webp",
            "last.png",
            "last.jpg",
            "last.webp",
            "prompt.txt",
            "render.mp4",
        ] {
            let _ = fs::remove_file(dir.join(file));
        }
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

#[cfg(test)]
mod tests {
    use super::*;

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
        let (files, quantization) = model_files(
            &dir,
            &TelaOptions {
                checkpoint: Some(checkpoint.clone()),
                video_vae: Some(vae),
                audio_vae: Some(invalid),
                ..Default::default()
            },
        );
        assert_eq!(quantization.flag(), "dit=w4a8");
        assert_eq!(files[0].path, checkpoint);
        assert!(files[0].problem.is_none());
        assert_eq!(files[1].problem.as_deref(), Some("找不到文件"));
        assert!(files[2].problem.is_none());
        assert_eq!(files[3].problem.as_deref(), Some("文件缺少 Safetensors 头"));
        fs::remove_dir_all(dir).unwrap();
    }
}
