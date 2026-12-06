import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") process.exit(0);

const version = "v0.4.11";
const archiveHash = "ee8327bd9f0ef267f01377f3daf216c4cc4a340d9f11370a5ebedd84958620fa";
const licenseHash = "930aca2185090bdfbd00641f6a44abd8ab9511a56affdc5a58b13c08a5d085a0";
const target = fileURLToPath(new URL("../src-tauri/resources/tela-runtime", import.meta.url));
const pinned = `${version} ${archiveHash}\n`;
const current = await readFile(join(target, "release.txt"), "utf8").catch(() => "");
if (current === pinned) {
    await Promise.all([readFile(join(target, "LICENSE")), access(join(target, "bin", "tela.exe"))]);
    process.exit(0);
}

const temp = await mkdtemp(join(tmpdir(), "intx-tela-"));
const stage = `${target}.stage`;
try {
    const zip = join(temp, "tela.zip");
    const response = await fetch(`https://github.com/sfumato-ai/tela/releases/download/${version}/tela-windows-x86_64.zip`);
    if (!response.ok || !response.body) throw new Error(`Tela 下载失败：HTTP ${response.status}`);
    const digest = createHash("sha256");
    await pipeline(Readable.fromWeb(response.body), async function* (chunks) {
        for await (const chunk of chunks) {
            digest.update(chunk);
            yield chunk;
        }
    }, createWriteStream(zip));
    if (digest.digest("hex") !== archiveHash) throw new Error("Tela 安装资源校验失败");

    const licenseResponse = await fetch(`https://raw.githubusercontent.com/sfumato-ai/tela/${version}/LICENSE`);
    if (!licenseResponse.ok) throw new Error("Tela 许可证下载失败");
    const license = Buffer.from(await licenseResponse.arrayBuffer());
    if (createHash("sha256").update(license).digest("hex") !== licenseHash) throw new Error("Tela 许可证校验失败");

    const extract = join(temp, "extract");
    const result = spawnSync("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-Command",
        "Expand-Archive -LiteralPath $env:INTX_TELA_ARCHIVE -DestinationPath $env:INTX_TELA_EXTRACT -ErrorAction Stop",
    ], { stdio: "inherit", env: { ...process.env, INTX_TELA_ARCHIVE: zip, INTX_TELA_EXTRACT: extract } });
    if (result.status !== 0) throw result.error ?? new Error("Tela 安装资源解压失败");
    await rm(stage, { recursive: true, force: true });
    await mkdir(stage, { recursive: true });
    for (const folder of ["bin", "assets", "presets"]) {
        await cp(join(extract, folder), join(stage, folder), { recursive: true });
    }
    await writeFile(join(stage, "LICENSE"), license);
    await writeFile(join(stage, "release.txt"), pinned);
    await rm(target, { recursive: true, force: true });
    await rename(stage, target);
} finally {
    await rm(temp, { recursive: true, force: true });
    await rm(stage, { recursive: true, force: true });
}
