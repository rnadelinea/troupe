// Downloads what build-transit.mjs and build-buses.mjs need, all open data that needs no key.
// Usage: node scripts/fetch-transit.mjs <empty folder>
import { download } from "./refresh-http.mjs";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DAY = 86_400_000;
/** How long the app may use a file. The job that calls this makes a new one long before then */
const GOOD_FOR = 400;

/** data.go.kr: file name, dataset, a heading it has to have */
const NATIONAL = {
  seoul: [["seoul-timetable.csv", 15098251, "역사명"], ["seoul-fares.csv", 15044259, "운임"], ["seoul-transfers.csv", 15044419, "환승"]],
  busan: [["busan-timetable.csv", 15082980, "열차"], ["busan-distances.csv", 3033564, "역"]],
};
/** data.seoul.go.kr: file name, dataset, how many of the newest */
const CITY = [["bus-stops.xlsx", "OA-1095", 1], ["bus-routes.xlsx", "OA-15066", 1], ["bus-names.xlsx", "OA-12830", 1], ["bus-times.zip", "OA-21217", 3]];

export function get(url, { timeoutMs = 25_000, zip = false, ...init } = {}) {
  return download([url], {
    ...init,
    timeoutMs,
    async read(response) {
      const bytes = Buffer.from(await response.arrayBuffer());
      // Some servers send a temporary error page with status 200.
      if (!bytes.length || (zip && bytes.subarray(0, 2).toString() !== "PK")) {
        throw new Error(zip ? "Expected a ZIP archive" : "Empty response");
      }
      return bytes;
    },
  });
}

/** A Korean file's text, whichever of the two ways it was saved */
export function textOf(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

/** A file from data.go.kr, and the day it was last changed */
export async function national(id, options = { timeoutMs: 180_000 }) {
  const page = (await get(`https://www.data.go.kr/data/${id}/fileData.do`)).toString("utf8");
  const detail = page.match(/uddi:[0-9a-f-]+[_0-9]*/)?.[0];
  const text = page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const updated = text.match(/수정일 (\d{4}-\d\d-\d\d)/)?.[1];
  if (!detail || !updated) throw new Error(`data.go.kr ${id}: the page isn't laid out as it was`);
  const metadata = `https://www.data.go.kr/tcs/dss/selectFileDataDownload.do?publicDataPk=${id}&publicDataDetailPk=${detail}&fileDetailSn=1`;
  const about = await download([metadata], { timeoutMs: 25_000, read: (response) => response.json() });
  const file = about.atchFileId ?? JSON.stringify(about).match(/"atchFileId":"([^"]+)/)?.[1];
  if (!file) throw new Error(`data.go.kr ${id}: no file to download`);
  return { bytes: await get(`https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=${file}&fileDetailSn=1`, options), updated };
}

/** The newest files of a data.seoul.go.kr dataset */
async function city(id, count) {
  const page = (await get(`https://data.seoul.go.kr/dataList/${id}/F/1/datasetView.do`)).toString("utf8");
  const infSeq = page.match(/id="frmFile"[\s\S]*?name="infSeq" value="(\d+)"/)?.[1];
  const listed = [...page.matchAll(/<span title="([^"]+)" onclick="javascript:downloadFile\('(\d+)'\)/g)].slice(0, count);
  if (!infSeq || listed.length < count) throw new Error(`data.seoul.go.kr ${id}: the page isn't laid out as it was`);
  const files = [];
  for (const [, name, seqNo] of listed) {
    const bytes = await get("https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false", {
      timeoutMs: 180_000,
      zip: true, // Workbooks are zips too
      method: "POST", body: new URLSearchParams({ infId: id, seqNo, seq: seqNo, infSeq }),
    });
    files.push({ name, bytes });
  }
  return files;
}

/** When a network's sources last changed, and until when to use what's built from them */
export function datesOf(folder, slug) {
  const { fetched, ...updated } = JSON.parse(readFileSync(join(folder, "dates.json"), "utf8"));
  return { updated: updated[slug], until: new Date(Date.parse(fetched) + GOOD_FOR * DAY).toISOString().slice(0, 10) };
}

async function fetchAll(dir) {
  mkdirSync(dir, { recursive: true });
  const dates = { fetched: new Date().toISOString().slice(0, 10) };
  for (const [slug, files] of Object.entries(NATIONAL)) {
    for (const [name, id, heading] of files) {
      const { bytes, updated } = await national(id);
      const text = textOf(bytes);
      if (!text.slice(0, text.indexOf("\n")).includes(heading)) throw new Error(`${name}: it has other columns now`);
      writeFileSync(join(dir, name), text);
      if (updated > (dates[slug] ?? "")) dates[slug] = updated;
    }
  }
  for (const [name, id, count] of CITY) {
    const files = await city(id, count);
    if (count === 1) {
      writeFileSync(join(dir, name), files[0].bytes);
      continue;
    }
    files.forEach(({ bytes }, i) => {
      const [zip, to] = [join(dir, `${i}.zip`), join(dir, `${i}`)];
      writeFileSync(zip, bytes);
      execFileSync("unzip", ["-q", "-o", "-j", zip, "-d", to]);
      const csv = readdirSync(to).find((f) => f.endsWith(".csv"));
      if (!csv) throw new Error(`${files[i].name}: no csv inside`);
      renameSync(join(to, csv), join(dir, `bus-times-${i + 1}.csv`));
      rmSync(zip);
      rmSync(to, { recursive: true });
    });
    // "tpss_route_section_speedh_2026.12.14-12.20.zip"
    const [, year, month, day] = files[0].name.match(/(\d{4})\.\d\d\.\d\d-(\d\d)\.(\d\d)/) ?? [];
    dates.buses = year ? `${year}-${month}-${day}` : dates.fetched;
  }
  writeFileSync(join(dir, "dates.json"), JSON.stringify(dates));
  console.log(dates);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir || (existsSync(dir) && readdirSync(dir).length)) throw new Error("Usage: node scripts/fetch-transit.mjs <empty folder>");
  await fetchAll(dir);
}
