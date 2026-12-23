// Run after adding or replacing locally hosted reels. Set FFMPEG if not on PATH.
import { mkdirSync, readdirSync, renameSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";

const dir = "public/reels";
for (const size of [240, 480]) {
  mkdirSync(dir + "/" + size, { recursive: true });
  for (const name of readdirSync(dir).sort()) {
    if (!/^[\w-]+\.mp4$/.test(name)) continue;
    const source = dir + "/" + name;
    const output = dir + "/" + size + "/" + name;
    if (statSync(output, { throwIfNoEntry: false })?.mtimeMs >= statSync(source).mtimeMs) continue;
    const temp = output + ".part";
    const limit = size === 240 ? "300k" : "800k";
    const scale = "scale='if(lt(iw,ih),min(iw," + size + "),-2)':'if(lt(iw,ih),-2,min(ih," + size + "))':flags=lanczos";
    const result = spawnSync(process.env.FFMPEG || "ffmpeg", [
      "-nostdin", "-y", "-loglevel", "error", "-i", source, "-map", "0:v:0", "-map", "0:a:0?",
      "-vf", scale, "-fpsmax", "30", "-c:v", "libx264", "-threads", "4", "-preset", "veryfast",
      "-pix_fmt", "yuv420p", "-crf", size === 240 ? "27" : "26", "-maxrate", limit, "-bufsize", limit,
      "-c:a", "aac", "-b:a", size === 240 ? "48k" : "80k", "-movflags", "+faststart",
      "-map_metadata", "-1", "-f", "mp4", temp,
    ], { stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error("Encoding failed: " + source);
    renameSync(temp, output);
    console.log(size + "p", name, statSync(output).size);
  }
}
