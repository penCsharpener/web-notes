import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  API_ROUTES,
  type DomainsResponse,
  type ListNotesResponse,
  type MeResponse,
  type Note,
  type ProfilesResponse,
  type PushRequest,
  type PushResponse,
  type TagsResponse,
} from "@wn/shared";
import { useToast } from "../components/toast";
import { getDeviceId } from "../lib/device";
import { buildEditedNote, type NoteEdit } from "../lib/edit-note";
import { type Filter, filterToApiQuery, profileQuery } from "../lib/filters";
import { ApiError, apiGet, apiPost } from "./client";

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

/** Domain counts, limited to one profile when `profile` is set (null = all profiles). */
export function useDomains(userId: string, profile: string | null) {
  return useQuery({
    queryKey: ["domains", userId, profile],
    queryFn: ({ signal }) =>
      apiGet<DomainsResponse>(API_ROUTES.domains, {
        userId,
        params: profileQuery(profile),
        signal,
      }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry,
  });
}

/** Tag counts, limited to one profile when `profile` is set (null = all profiles). */
export function useTags(userId: string, profile: string | null) {
  return useQuery({
    queryKey: ["tags", userId, profile],
    queryFn: ({ signal }) =>
      apiGet<TagsResponse>(API_ROUTES.tags, { userId, params: profileQuery(profile), signal }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry,
  });
}

/** The user's profiles with note counts, "default" first. */
export function useProfiles(userId: string) {
  return useQuery({
    queryKey: ["profiles", userId],
    queryFn: ({ signal }) => apiGet<ProfilesResponse>(API_ROUTES.profiles, { userId, signal }),
    staleTime: 60_000,
    retry,
  });
}

export interface UpdateNoteVars {
  note: Note;
  edit: NoteEdit;
}

/**
 * Save an edit through the sync push endpoint (last-write-wins). On "applied" the note cache is
 * updated in place and lists, tags and domains are refetched; failures show a toast and reject.
 */
export function useUpdateNote(userId: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: async ({ note, edit }: UpdateNoteVars): Promise<Note> => {
      const deviceId = getDeviceId();
      const pushed = buildEditedNote(note, edit, deviceId);
      const body: PushRequest = { deviceId, notes: [pushed] };
      const res = await apiPost<PushResponse>(API_ROUTES.syncPush, body, { userId });
      const result = res.results.find((r) => r.id === note.id);
      if (!result) throw new Error("The server did not confirm the save.");
      if (result.status === "stale") {
        if (result.note) qc.setQueryData(["note", userId, note.id], result.note);
        void qc.invalidateQueries({ queryKey: ["note", userId, note.id] });
        void qc.invalidateQueries({ queryKey: ["notes", userId] });
        throw new Error(
          "Not saved: this note was changed elsewhere. The latest version is loaded.",
        );
      }
      if (result.status === "rejected") {
        throw new Error(`Could not save: ${result.error ?? "the server rejected the note."}`);
      }
      return { ...pushed, seq: result.seq };
    },
    onSuccess: (saved) => {
      qc.setQueryData(["note", userId, saved.id], saved);
      void qc.invalidateQueries({ queryKey: ["notes", userId] });
      void qc.invalidateQueries({ queryKey: ["tags", userId] });
      void qc.invalidateQueries({ queryKey: ["domains", userId] });
      void qc.invalidateQueries({ queryKey: ["profiles", userId] });
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        toast(
          e.isNetwork
            ? "Could not reach the server. Your edit was not saved."
            : `Could not save (${e.problem?.title ?? e.status}).`,
        );
      } else toast(e instanceof Error ? e.message : "Could not save the note.");
    },
  });
}
