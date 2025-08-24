import axios from "axios";
import { parseStringPromise } from "xml2js";

const API_URL = "http://lyrics.alsong.co.kr/alsongwebservice/service1.asmx";
const USER_AGENT = "gSOAP/2.7";
const ENC_DATA =
  "7c2d15b8f51ac2f3b2a37d7a445c3158455defb8a58d621eb77a3ff8ae4921318e49cefe24e515f79892a4c29c9a3e204358698c1cfe79c151c04f9561e945096ccd1d1c0a8d8f265a2f3fa7995939b21d8f663b246bbc433c7589da7e68047524b80e16f9671b6ea0faaf9d6cde1b7dbcf1b89aa8a1d67a8bbc566664342e12";

// 기본: SOAP 1.1 + ALSongWebServer
const CT_SOAP11 = "text/xml; charset=utf-8";
const NS_PRIMARY = "ALSongWebServer";
const NS_FALLBACK = "ALSongWebService";

// 간단한 메모리 캐시
const cache = Object.create(null);

// 다국어/특수문자 안전 전달
const cdata = (v) => (v == null ? "" : `<![CDATA[${String(v)}]]>`);

// SOAP 1.1 Envelope 생성
function buildEnvelope(action, params, ns) {
  const paramXml = Object.entries(params)
    .map(([k, v]) => `<${k}>${cdata(v)}</${k}>`)
    .join("");
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ` +
    `xmlns:xsd="http://www.w3.org/2001/XMLSchema" ` +
    `xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">` +
    `<soap:Body>` +
    `<${action} xmlns="${ns}">` +
    `<encData>${ENC_DATA}</encData>` +
    paramXml +
    `</${action}>` +
    `</soap:Body>` +
    `</soap:Envelope>`
  );
}

// xml2js 파서
async function parseXml(xml) {
  return parseStringPromise(xml, { explicitArray: false });
}

export class EggSongLyricProvider {
  constructor(_config, logger) {
    const [config, setConfig] = _config;
    this.name = "EggSong";
    this.config = config();
    this.setConfig = setConfig;
    this.logger = logger;
  }

  // SOAP 요청: ALSongWebServer 우선, 실패 시 ALSongWebService로 1회 폴백
  async soapRequest(action, params) {
    const attempts = [
      { ns: NS_PRIMARY, sa: `${NS_PRIMARY}/${action}` },
      { ns: NS_FALLBACK, sa: `${NS_FALLBACK}/${action}` },
    ];

    for (let i = 0; i < attempts.length; i++) {
      const { ns, sa } = attempts[i];
      const envelope = buildEnvelope(action, params, ns);
      try {
        const res = await axios.post(API_URL, envelope, {
          headers: { "Content-Type": CT_SOAP11, "User-Agent": USER_AGENT, SOAPAction: sa },
          timeout: 15000,
        });
        if (typeof res.data === "string" && res.data.includes("<soap:Fault>")) {
          // SOAP Fault면 다음 시도
          continue;
        }
        const parsed = await parseXml(res.data);
        if (parsed) return parsed;
      } catch {
        // 오류 시 다음 조합 시도
        continue;
      }
    }
    return null;
  }

  // 가사 검색
  async searchLyrics(params) {
    const result = await this.soapRequest("GetResembleLyricList2", {
      title: params.title ?? "",
      artist: params.artist ?? "",
      pageNo: "1",
    });
    if (!result) return [];

    const list =
      result?.["soap:Envelope"]?.["soap:Body"]?.["GetResembleLyricList2Response"]?.[
        "GetResembleLyricList2Result"
      ]?.["ST_SEARCHLYRIC_LIST"];

    const items = Array.isArray(list) ? list : list ? [list] : [];
    if (items.length === 0) return [];

    return items.map((it) => ({
      id: it.lyricID,
      title: it.title,
      artist: it.artist,
      album: it.album,
      playtime: it.playtime ? parseInt(it.playtime, 10) * 1000 : undefined,
    }));
  }

  // ID로 가사 상세
  async getLyricById(id) {
    if (cache[id]) return cache[id];

    const result = await this.soapRequest("GetLyricByID2", { lyricID: id });
    const data = result?.["soap:Envelope"]?.["soap:Body"]?.["GetLyricByID2Response"]?.["output"];
    if (!data || !data.lyric) return null;

    const lyricObj = this.parseLyric(data.lyric);
    const payload = {
      id: data.lyricID,
      title: data.title,
      artist: data.artist,
      album: data.album,
      playtime: data.playtime ? parseInt(data.playtime, 10) * 1000 : undefined,
      lyric: lyricObj,
      lyricRaw: data.lyric,
    };
    cache[id] = payload;
    return payload;
  }

  // 통합 가사 조회
  async getLyric(params) {
    if (params.page && params.page > 1) return null;

    const key = JSON.stringify({
      t: params.title || "",
      a: params.artist || "",
      p: params.playtime || 0,
    });
    if (cache[key]) return cache[key];

    const results = await this.searchLyrics(params);
    if (results.length === 0) return null;

    const first = results[0];
    const detail = await this.getLyricById(first.id);
    if (detail) cache[key] = detail;
    return detail;
  }

  // [mm:ss.xx] 태그 파싱 → { ms: [line, ...] }
  parseLyric(lyricStr) {
    const out = {};
    const re = /\[(\d{2}):(\d{2})\.(\d{2})\]/g;
    const lines = String(lyricStr).split("\n").map((l) => l.replace(/\r$/, ""));

    for (const line of lines) {
      const matches = [...line.matchAll(re)];
      const text = line.replace(re, "").trim();
      if (!text) continue;

      for (const m of matches) {
        const ms =
          parseInt(m[1], 10) * 60000 + parseInt(m[2], 10) * 1000 + parseInt(m[3], 10) * 10;
        if (!out[ms]) out[ms] = [];
        out[ms].push(text);
      }
    }
    return out;
  }

  getOptions() {
    return [];
  }

  onOptionChange() {}
}
