import type { Character, CharacterFailure, DailyNote } from './protocol.ts';

export const DEVELOPMENT_PATH = '/api/dsh-wuwa-assistant/development';
export const MAX_IMPORT_BYTES = 16 * 1024 * 1024;

export interface ExportRole {
  id: string;
  name: string;
  daily?: DailyNote;
  roster: {
    order: number[];
    characters: Character[];
    failures: CharacterFailure[];
    fetchedAt?: number;
    updatedAt?: Record<string, number>;
  };
}

export interface DevelopmentFile {
  format: 'dsh-wuwa-assistant-dev-data';
  schemaVersion: 1;
  exportedAt: string;
  pluginVersion: string;
  data: { roles: ExportRole[]; selectedRole: string };
}

export interface DevelopmentStatus {
  enabled: boolean;
  local: boolean;
  imported?: Pick<DevelopmentFile, 'exportedAt' | 'pluginVersion' | 'schemaVersion'> & {
    fileName: string;
    count: number;
    loaded: number;
    disconnected: boolean;
  };
}

export type DevelopmentRequest =
  | { action: 'status' | 'clear' | 'export' }
  | { action: 'enable'; enabled: boolean }
  | { action: 'source'; local: boolean }
  | { action: 'import'; fileName: string; file: unknown };
