import { PrismaClient, type VideoProject } from '@prisma/client';

const prisma = new PrismaClient();

export interface HydratedVideoProject {
  id: string;
  title: string;
  subreddit: string;
  aspectRatio: string;
  visualMode: string;
  voiceName: string;
  scriptData: unknown;
  createdAt: Date;
  updatedAt: Date;
  userId: string;
}

export interface IUpsertVideoProjectDTO {
  id?: string;
  title: string;
  subreddit: string;
  aspectRatio: '9:16' | '16:9';
  visualMode: 'hook_card_captions' | 'reading_in_card';
  voiceName: string;
  scriptData: unknown;
}

export interface IUpsertVideoProjectResult {
  project: HydratedVideoProject;
  updated: boolean;
}

const DEFAULT_PROJECTS_LIMIT = 50;

function deserializeScriptData(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function hydrateProject(project: VideoProject): HydratedVideoProject {
  return {
    ...project,
    scriptData: deserializeScriptData(project.scriptData),
  };
}

export class VideoProjectRepository {
  async findByUserId(userId: string): Promise<HydratedVideoProject[]> {
    const rows = await prisma.videoProject.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: DEFAULT_PROJECTS_LIMIT,
    });
    return rows.map(hydrateProject);
  }

  async upsertByUser(
    userId: string,
    data: IUpsertVideoProjectDTO,
  ): Promise<IUpsertVideoProjectResult> {
    const serializedScript = JSON.stringify(data.scriptData);

    if (data.id) {
      const existing = await prisma.videoProject.findFirst({
        where: { id: data.id, userId },
        select: { id: true },
      });

      if (existing) {
        const updatedProject = await prisma.videoProject.update({
          where: { id: existing.id },
          data: {
            title: data.title,
            subreddit: data.subreddit,
            aspectRatio: data.aspectRatio,
            visualMode: data.visualMode,
            voiceName: data.voiceName,
            scriptData: serializedScript,
          },
        });
        return { project: hydrateProject(updatedProject), updated: true };
      }
    }

    const createdProject = await prisma.videoProject.create({
      data: {
        title: data.title,
        subreddit: data.subreddit,
        aspectRatio: data.aspectRatio,
        visualMode: data.visualMode,
        voiceName: data.voiceName,
        scriptData: serializedScript,
        userId,
      },
    });
    return { project: hydrateProject(createdProject), updated: false };
  }

  async deleteByIdAndUser(id: string, userId: string): Promise<boolean> {
    const result = await prisma.videoProject.deleteMany({
      where: { id, userId },
    });
    return result.count > 0;
  }
}
