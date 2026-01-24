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
  constructor(_config, useShazam, logger) {
    const [config, setConfig] = _config;
    this.name = "EggSong";
    this.config = config();
    this.setConfig = setConfig;
    this.useShazam = useShazam;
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

  async refineWithShazam(title, artist, userPlaytime) {
    try {
      const term = encodeURIComponent(`${title} ${artist}`);
      let url = `https://www.shazam.com/services/amapi/v1/catalog/KR/search?types=songs&term=${term}&limit=5`;
      let res = await axios.get(url, { timeout: 5000 });
      let songs = res.data?.results?.songs?.data;

      if (!songs || songs.length === 0) return null;

      // [수정] findFlexibleBestMatch로 함수명 통일
      let bestMatch = this.findFlexibleBestMatch(songs, userPlaytime);
      let audioLocale = bestMatch.attributes.audioLocale;

      if (audioLocale === 'ja') {
        this.logger.info(`[EggSong] 일본어 곡 감지 (${audioLocale}), JP 카탈로그 재조회...`);
        const jpUrl = `https://www.shazam.com/services/amapi/v1/catalog/JP/search?types=songs&term=${term}&limit=5`;
        const jpRes = await axios.get(jpUrl, {
          timeout: 5000,
          headers: { 'Accept-Language': 'ja-JP' }
        });

        const jpSongs = jpRes.data?.results?.songs?.data;
        if (jpSongs && jpSongs.length > 0) {
          // [수정] findFlexibleBestMatch로 함수명 통일
          bestMatch = this.findFlexibleBestMatch(jpSongs, userPlaytime);
        }
      }

      return {
        title: bestMatch.attributes.name,
        artist: bestMatch.attributes.artistName,
        duration: bestMatch.attributes.durationInMillis,
        isrc: bestMatch.attributes.isrc
      };
    } catch (e) {
      this.logger.error(`[EggSong] Shazam API Error: ${e.message}`);
      return null;
    }
  }

  /**
   * 검색 결과 중 최적의 후보를 선정합니다.
   * @param {Array} songs 샤잠 검색 결과 리스트
   * @param {number} targetMs 사용자가 재생 중인 곡의 길이
   * @param {number} threshold 허용 임계값 (기본 5000ms = 5초)
   */
  findFlexibleBestMatch(songs, targetMs, threshold = 5000) {
    if (!songs || songs.length === 0) return null;
    if (!targetMs) return songs[0]; // 재생 시간 정보가 없으면 텍스트 일치도가 높은 1순위 반환

    const topResult = songs[0];
    const topDuration = topResult.attributes.durationInMillis;
    const topDiff = Math.abs(topDuration - targetMs);

    // 💡 핵심 로직: 검색 1순위 결과의 오차가 임계값(5초) 이내라면,
    // 텍스트 검색 정확도가 높은 1순위를 그대로 사용합니다.
    if (topDiff <= threshold) {
      this.logger.info(`[EggSong] 1순위 결과 신뢰 (오차: ${topDiff}ms)`);
      return topResult;
    }

    // 1순위 결과가 너무 많이 차이 난다면(예: 라이브 버전 등),
    // 전체 목록(limit 5)에서 가장 시간이 유사한 후보를 찾습니다.
    this.logger.info(`[EggSong] 1순위 오차 과다(${topDiff}ms), 전체 목록 대조 시작...`);
    let best = topResult;
    let minDiff = topDiff;

    songs.forEach((song) => {
      const diff = Math.abs(song.attributes.durationInMillis - targetMs);
      if (diff < minDiff) {
        minDiff = diff;
        best = song;
      }
    });

    return best;
  }

  async searchLyrics(params) {
    const rawTitle = (params.title ?? "").trim();
    const rawArtist = (params.artist ?? "").trim();
    let title = rawTitle;
    let artist = rawArtist;
    let isBypass = false;

    // 1. ?? 커맨드 체크: 모든 자동 보정 및 폴백을 무시하고 입력값으로만 검색
    if (title.startsWith("??")) {
      isBypass = true;
      title = title.substring(2).trim();
      this.logger.info(`[EggSong] 직접 검색(??): ${title} - ${artist}`);
    }

    let targetTitle = title;
    let targetArtist = artist;
    let targetDuration = params.playtime ?? 0;
    let isRefined = false;

    // 2. 샤잠 정제 시도
    if (this.useShazam() && !isBypass) {
      const refined = await this.refineWithShazam(title, artist, targetDuration);
      if (refined) {
        targetTitle = refined.title;
        targetArtist = refined.artist;
        targetDuration = refined.duration;
        isRefined = true;
        this.logger.info(`[EggSong] Shazam 정제 성공: ${targetArtist} - ${targetTitle}`);
      }
    }

    // [Helper] 알송 검색을 수행하고 결과를 배열로 반환
    const fetchFromAlsong = async (t, a) => {
      const res = await this.soapRequest("GetResembleLyricList2", { title: t, artist: a, pageNo: "1" });
      const list = res?.["soap:Envelope"]?.["soap:Body"]?.["GetResembleLyricList2Response"]?.["GetResembleLyricList2Result"]?.["ST_SEARCHLYRIC_LIST"];
      return Array.isArray(list) ? list : list ? [list] : [];
    };

    // 3. 단계별 검색 시도 (Waterfall)
    // 1단계: 현재 타겟 정보(샤잠 또는 원본)로 검색
    let items = await fetchFromAlsong(targetTitle, targetArtist);

    // 2단계: 결과가 없고 아티스트가 있다면 제목으로만 검색
    if (items.length === 0 && targetArtist !== "") {
      this.logger.info(`[EggSong] 1단계 실패, 제목으로 재검색: ${targetTitle}`);
      items = await fetchFromAlsong(targetTitle, "");
    }

    // 3단계: 샤잠 정제를 사용했는데도 결과가 없다면, '원본 정보'로 완전 회귀
    if (items.length === 0 && !isBypass && isRefined) {
      this.logger.warn(`[EggSong] 샤잠 정보로 가사를 찾지 못함. 원본 정보로 회귀합니다: ${rawTitle} - ${rawArtist}`);

      // 원본 제목 + 원본 가수
      items = await fetchFromAlsong(rawTitle, rawArtist);

      // 4단계: 원본 정보로도 없다면 원본 제목으로만 검색
      if (items.length === 0 && rawArtist !== "") {
        this.logger.info(`[EggSong] 원본 정보 실패, 원본 제목으로 최종 검색: ${rawTitle}`);
        items = await fetchFromAlsong(rawTitle, "");
      }
    }

    if (items.length === 0) return [];

    // 5. 결과 매핑 및 텍스트 유사도 점수 부여
    const mappedItems = items.map((it) => {
      let score = 0;
      const alsongTitle = (it.title ?? "").toLowerCase();
      const alsongArtist = (it.artist ?? "").toLowerCase();
      const goalTitle = targetTitle.toLowerCase();
      const goalArtist = targetArtist.toLowerCase();

      // 점수 가중치: 제목 일치가 가수 일치보다 중요함
      if (alsongTitle === goalTitle) score += 50; // 제목 완전 일치
      else if (alsongTitle.includes(goalTitle) || goalTitle.includes(alsongTitle)) score += 20; // 제목 포함

      if (alsongArtist === goalArtist) score += 30; // 가수 완전 일치
      else if (alsongArtist.includes(goalArtist) || goalArtist.includes(alsongArtist)) score += 10; // 가수 포함

      return {
        id: it.lyricID,
        title: it.title,
        artist: it.artist,
        album: it.album,
        playtime: 0, // 어차피 안 들어오므로 0으로 고정
        matchScore: score // 정렬을 위한 점수 저장
      };
    });

    // 6. 점수가 높은 순(내림차순)으로 정렬
    // 이제 샤잠이 찾아준 원문과 가장 비슷한 알송 가사가 0번 인덱스로 올라옵니다.
    mappedItems.sort((a, b) => b.matchScore - a.matchScore);

    this.logger.info(`[EggSong] 텍스트 유사도 정렬 완료 (최고 점수: ${mappedItems[0].matchScore})`);

    return mappedItems;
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

  // 통합 가사 조회 - lyrs에서 사용하지 않는 데드코드인듯...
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

  onOptionChange() { }
}
