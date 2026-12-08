// Files and media tools: archives and compressors, folders, audio (WAV/AIFF/FLAC) and media containers (MP4/MOV/MKV).
import { tools as audio } from "./files-media-audio";
import { tools as files } from "./files-media-files";
import { tools as video } from "./files-media-video";
import type { Tool } from "./kit";

export const tools: Tool[] = [...files, ...audio, ...video];
