use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::Manager;

const FL2VA_INT8: &str = "minimax_h3_fl2va_pruned_int8_convrot.safetensors";
const FL2VA_INT4: &str = "minimax-h3-fl2va-int4.safetensors";
const WEIGHTS: &[(&str, &str)] = &[
    (
        "text_encoders",
        "qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
    ),
    ("vae", "minimax_h3_video_vae_int8_convrot.safetensors"),
    ("vae", "minimax_h3_audio_vae_fp32.safetensors"),
];

#[derive(Default)]
pub struct TelaJobs(Mutex<HashSet<String>>);

#[derive(Serialize)]
pub struct TelaCheck {
    ready: bool,
    gpu: Option<String>,
    problems: Vec<String>,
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

fn model_exists(models: &Path, folder: &str, name: &str) -> bool {
    fs::metadata(models.join(folder).join(name)).is_ok_and(|file| file.is_file() && file.len() > 0)
}

fn checkpoint(models: &Path) -> Option<(&'static str, &'static str)> {
    [(FL2VA_INT8, "dit=int8"), (FL2VA_INT4, "dit=w4a8")]
        .into_iter()
        .find(|(name, _)| model_exists(models, "diffusion_models", name))
}

fn missing_weights(models: &Path) -> Vec<String> {
    let mut problems = Vec::new();
    if checkpoint(models).is_none() {
        problems.push(format!(
            "缺少 diffusion_models/{FL2VA_INT8} 或 {FL2VA_INT4}"
        ));
    }
    problems.extend(WEIGHTS.iter().filter_map(|(folder, name)| {
        (!model_exists(models, folder, name)).then(|| format!("缺少 {folder}/{name}"))
    }));
    problems
}

#[tauri::command]
pub async fn check_tela(app: tauri::AppHandle, models: String) -> Result<TelaCheck, String> {
    let binary = executable(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let models = Path::new(&models);
        let mut problems = missing_weights(models);
        let mut gpu = None;
        match binary {
            Ok(binary) => {
                let output = command(&binary)
                    .arg("doctor")
                    .arg("--json")
                    .arg("--models")
                    .arg(models)
                    .output()
                    .map_err(message)?;
                let report: serde_json::Value = serde_json::from_slice(&output.stdout)
                    .map_err(|_| "Tela 无法完成设备检测，请检查 NVIDIA 驱动和运行时".to_string())?;
                if report["gpu"]["ok"].as_bool() == Some(true) {
                    gpu = report["gpu"]["name"].as_str().map(str::to_owned);
                } else {
                    problems.push("Tela 未检测到可用的 NVIDIA CUDA 设备".into());
                }
                for tool in ["ffmpeg", "ffprobe"] {
                    if report["media"][tool].as_bool() != Some(true) {
                        problems.push(format!("找不到 {tool}，请将其加入系统 PATH"));
                    }
                }
            }
            Err(error) => problems.push(error),
        }
        Ok(TelaCheck {
            ready: problems.is_empty(),
            gpu,
            problems,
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

fn render(binary: &Path, dir: &Path, request: TelaRequest) -> Result<(), String> {
    let (checkpoint, quantization) =
        checkpoint(&request.models).ok_or("找不到 Tela 支持的 FL2VA 主模型")?;
    let first = dir.join(format!("first.{}", image_extension(&request.first_frame)?));
    let last = dir.join(format!("last.{}", image_extension(&request.last_frame)?));
    let prompt = dir.join("prompt.txt");
    let output = dir.join("render.mp4");
    fs::write(&first, request.first_frame).map_err(message)?;
    fs::write(&last, request.last_frame).map_err(message)?;
    fs::write(&prompt, request.prompt).map_err(message)?;
    let stderr = fs::File::create(dir.join("render.log")).map_err(message)?;
    let status = command(binary).arg("render")
        .arg("--models").arg(request.models)
        .args(["--checkpoint", checkpoint, "--quant", quantization, "--lora", "none"])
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
    let probe = command(Path::new("ffprobe"))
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
    let missing = missing_weights(&request.models);
    if !request.models.is_absolute() || !missing.is_empty() {
        return Err(format!("请先配置 Tela 模型目录。{}", missing.join("，")));
    }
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
        if let Err(error) = render(&binary, &dir, request) {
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
