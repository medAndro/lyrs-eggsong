import { EggSongLyricProvider } from "./provider.js";

export default ({ useConfig, registerLyricProvider, logger }) => {
  logger.info("[Lyrs] [EggSong] Initializing EggSong lyric provider...");
  registerLyricProvider(new EggSongLyricProvider(useConfig(), logger));
};
