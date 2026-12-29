declare module 'ffprobe-static' {
  const ffprobeStatic: { path: string };
  export default ffprobeStatic;
}

declare module 'ffmpeg-static' {
  const ffmpegPath: string | null;
  export default ffmpegPath;
}

declare module '@hyperframes/producer' {
  export interface RenderJobProgress {
    progress?: number;
    currentStage?: string;
    status?: string;
  }

  export function createRenderJob(options: {
    fps: number;
    quality: 'draft' | 'standard' | 'high';
    format: 'mp4' | 'webm';
    entryFile: string;
    strictness?: 'strict' | 'best-effort';
    includeOutsideScripts?: boolean;
  }): RenderJobProgress;

  export function executeRenderJob(
    job: RenderJobProgress,
    jobDir: string,
    outputPath: string,
    onProgress?: (currentJob: RenderJobProgress, message?: string) => void,
  ): Promise<void>;
}
