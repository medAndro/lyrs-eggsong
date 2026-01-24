import { EggSongLyricProvider } from "./provider.js";

const translation = {
  ko: {
    useShazam: {
      name: '샤잠 검색 보정 사용',
      description: '샤잠 API로 검색 정확도를 높입니다. 검색어 앞에 "??"를 붙이면(예: ??강남스타일) 이 기능을 임시로 끄고 직접 검색합니다.',
    },
  },
  en: {
    useShazam: {
      name: 'Use Shazam Optimization',
      description: 'Improve search accuracy via Shazam API. Use "??" prefix (e.g., ??GangnamStyle) to bypass refinement and search exactly what you typed.',
    },
  },
};

export default ({ useConfig, useSetting, registerLyricProvider, logger }) => {
  const [config] = useConfig();
  const lang = config().language ?? 'ko';

  // 샤잠 온오프 설정 정의 (기본값: true)
  const useShazam = useSetting({
    type: 'boolean',
    key: 'use-shazam-optimizer',
    defaultValue: true,
    name: translation[lang]?.useShazam.name ?? translation.en.useShazam.name,
    description: translation[lang]?.useShazam.description ?? translation.en.useShazam.description,
  });

  logger.info("[Lyrs] [EggSong] Initializing EggSong lyric provider...");

  // 프로바이더 생성 시 useShazam 설정 함수를 함께 전달합니다.
  registerLyricProvider(new EggSongLyricProvider(useConfig(), useShazam, logger));
};