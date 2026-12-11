import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  API_ROUTES,
  type DomainsResponse,
  type ListNotesResponse,
  type MeResponse,
  type Note,
  type TagsResponse,
} from "@wn/shared";
import { type Filter, filterToApiQuery } from "../lib/filters";
import { ApiError, apiGet } from "./client";

const NO_RETRY_STATUSES = new Set([400, 404, 410]);
const retry = (count: number, e: unknown) =>
  !(e instanceof ApiError && (NO_RETRY_STATUSES.has(e.status) || e.status === 0)) && count < 1;

export function useMe(userId: string) {
  return useQuery({
    queryKey: ["me", userId],
    queryFn: ({ signal }) => apiGet<MeResponse>(API_ROUTES.me, { userId, signal }),
    staleTime: 15_000,
    retry,
  });
}

export function useNotes(userId: string, filter: Filter) {
  const params = filterToApiQuery(filter);
  return useQuery({
    queryKey: ["notes", userId, params.toString()],
    queryFn: ({ signal }) =>
      apiGet<ListNotesResponse>(API_ROUTES.notes, { userId, params, signal }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry,
  });
}

export function useNote(userId: string, id: string | null, initial?: Note) {
  return useQuery({
    queryKey: ["note", userId, id],
    queryFn: ({ signal }) => apiGet<Note>(API_ROUTES.note(id ?? ""), { userId, signal }),
    enabled: id !== null,
    initialData: initial,
    staleTime: 15_000,
    retry,
  });
}

export function useDomains(userId: string) {
  return useQuery({
    queryKey: ["domains", userId],
    queryFn: ({ signal }) => apiGet<DomainsResponse>(API_ROUTES.domains, { userId, signal }),
    staleTime: 60_000,
    retry,
  });
}

export function useTags(userId: string) {
  return useQuery({
    queryKey: ["tags", userId],
    queryFn: ({ signal }) => apiGet<TagsResponse>(API_ROUTES.tags, { userId, signal }),
    staleTime: 60_000,
    retry,
  });
}
