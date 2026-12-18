/**
 * Central source registry. Adding a source = implementing a SourceAdapter in
 * one of the adapter groups and adding it to that group's index.ts. No UI
 * changes are required: the client discovers sources via GET /api/sources.
 */
import type { SourceAdapter, SourceInfo } from './types';
import { remoteAdapters } from './adapters/remote';
import { atsAdapters } from './adapters/ats';
import { apisAdapters } from './adapters/apis';

export const ADAPTERS: SourceAdapter[] = [...apisAdapters, ...atsAdapters, ...remoteAdapters];

const byId = new Map(ADAPTERS.map((a) => [a.def.id, a]));

export function getAdapter(id: string): SourceAdapter | undefined {
  return byId.get(id);
}

export function isAdapterConfigured(a: SourceAdapter, env: Record<string, string | undefined> = process.env): boolean {
  if (a.isConfigured) return a.isConfigured(env);
  if (!a.def.requiresConfig) return true;
  return a.def.requiresConfig.env.every((k) => !!env[k]);
}

export function listSources(env: Record<string, string | undefined> = process.env): SourceInfo[] {
  return ADAPTERS.map((a) => ({
    ...a.def,
    configured: isAdapterConfigured(a, env),
    ...(a.companyCount !== undefined ? { companyCount: a.companyCount } : {}),
  }));
}
