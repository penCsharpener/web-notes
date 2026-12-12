import { type DateRangePresetId, dateRangePreset } from "@wn/shared";
import { useMemo, useState } from "react";
import { useDomains, useProfiles, useTags } from "../api/hooks";
import { cn } from "../lib/cn";
import {
  type Filter,
  hasAnyFilter,
  isoEndToLocalDate,
  isoToLocalDate,
  localDateToIso,
  localDateToIsoEnd,
  resetFilters,
} from "../lib/filters";
import { profileEntries, showProfileSection } from "../lib/profiles";
import { DebouncedInput } from "./DebouncedInput";
import { Button, Checkbox, Segmented, Select } from "./ui";

const DOMAINS_SHOWN = 8;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function FilterSidebar({
  userId,
  filter,
  onChange,
  onReset,
}: {
  userId: string;
  filter: Filter;
  onChange: (patch: Partial<Filter>) => void;
  onReset: (next: Filter) => void;
}) {
  const profiles = useProfiles(userId);
  const domains = useDomains(userId, filter.profile);
  const tags = useTags(userId, filter.profile);
  const [domainQuery, setDomainQuery] = useState("");
  const [showAllDomains, setShowAllDomains] = useState(false);

  const allDomains = domains.data?.items ?? [];
  const visibleDomains = useMemo(() => {
    const q = domainQuery.trim().toLowerCase();
    const matches = q ? allDomains.filter((d) => d.domain.includes(q)) : allDomains;
    if (q || showAllDomains) return matches;
    const head = matches.slice(0, DOMAINS_SHOWN);
    const selected = matches.find((d) => d.domain === filter.domain);
    return selected && !head.includes(selected) ? [...head.slice(0, -1), selected] : head;
  }, [allDomains, domainQuery, showAllDomains, filter.domain]);

  function applyRange(id: string) {
    if (id === "any") onChange({ from: "", to: "" });
    else {
      const r = dateRangePreset(id as DateRangePresetId);
      onChange({ from: r.from, to: r.to });
    }
  }

  return (
    <div className="flex flex-col gap-5 px-4 py-5">
      {showProfileSection(profiles.data?.items, filter.profile) && (
        <Section title="Profile">
          <Checkbox
            checked={filter.profile === null}
            count={profiles.data?.items.reduce((sum, p) => sum + p.count, 0)}
            onChange={() => {
              if (filter.profile !== null) onChange({ profile: null });
            }}
          >
            All profiles
          </Checkbox>
          {profileEntries(profiles.data?.items, filter.profile).map((p) => (
            <Checkbox
              key={p.profile}
              checked={filter.profile === p.profile}
              count={p.count}
              onChange={(on) => onChange({ profile: on ? p.profile : null })}
            >
              <span title={p.profile}>{p.profile}</span>
            </Checkbox>
          ))}
        </Section>
      )}

      <Section title="Domain">
        {allDomains.length > DOMAINS_SHOWN && (
          <DebouncedInput
            small
            delay={100}
            value={domainQuery}
            onCommit={setDomainQuery}
            placeholder="Filter domains"
            aria-label="Filter domains"
            className="mb-1.5"
          />
        )}
        {domains.isPending && <p className="m-0 text-sm text-muted">Loading…</p>}
        {domains.isError && <p className="m-0 text-sm text-danger">Could not load domains.</p>}
        {domains.isSuccess && allDomains.length === 0 && (
          <p className="m-0 text-sm text-muted">No domains yet.</p>
        )}
        {visibleDomains.map((d) => (
          <Checkbox
            key={d.domain}
            checked={filter.domain === d.domain}
            count={d.count}
            onChange={(on) => onChange({ domain: on ? d.domain : "" })}
          >
            <span title={d.domain}>{d.domain}</span>
          </Checkbox>
        ))}
        {!domainQuery && allDomains.length > DOMAINS_SHOWN && (
          <button
            type="button"
            onClick={() => setShowAllDomains((v) => !v)}
            className="py-1 text-sm text-accent-fg hover:underline"
          >
            {showAllDomains ? "Show fewer" : `Show all ${allDomains.length}`}
          </button>
        )}
        {filter.domain && (
          <div className="mt-1">
            <Checkbox
              checked={filter.includeSubdomains}
              onChange={(on) => onChange({ includeSubdomains: on })}
            >
              Include subdomains
            </Checkbox>
          </div>
        )}
      </Section>

      <Section title="Address contains">
        <DebouncedInput
          small
          mono
          value={filter.key}
          onCommit={(v) => onChange({ key: v })}
          placeholder="/docs/retries"
          aria-label="Address contains"
          autoComplete="off"
          spellCheck={false}
        />
      </Section>

      <Section title="Status">
        <Checkbox
          checked={filter.todo !== "all"}
          onChange={(on) => onChange({ todo: on ? "only" : "all" })}
        >
          To-do
        </Checkbox>
        {filter.todo !== "all" && (
          <Segmented
            label="To-do state"
            value={filter.todo}
            onChange={(todo) => onChange({ todo })}
            className="my-1 flex"
            options={[
              { value: "only", label: "Any" },
              { value: "open", label: "Open" },
              { value: "done", label: "Done" },
            ]}
          />
        )}
        <Checkbox
          checked={filter.reminder !== "all"}
          onChange={(on) => onChange({ reminder: on ? "has" : "all" })}
        >
          Has reminder
        </Checkbox>
        {filter.reminder !== "all" && (
          <Select
            small
            aria-label="Reminder timing"
            value={filter.reminder}
            onChange={(e) => onChange({ reminder: e.target.value as Filter["reminder"] })}
            className="my-1"
          >
            <option value="has">Any time</option>
            <option value="upcoming">Upcoming</option>
            <option value="past">Past (due)</option>
            <option value="none">No reminder</option>
          </Select>
        )}
      </Section>

      <Section title="Expiry">
        <Segmented
          label="Expiry"
          value={filter.expiry}
          onChange={(expiry) => onChange({ expiry })}
          className="flex"
          options={[
            { value: "active", label: "Active" },
            { value: "expiring", label: "Soon" },
            { value: "expired", label: "Expired" },
            { value: "all", label: "All" },
          ]}
        />
      </Section>

      {(tags.data?.items.length ?? 0) > 0 && (
        <Section title="Tags">
          <div className="flex flex-wrap gap-1.5">
            {tags.data?.items.map((t) => {
              const on = filter.tags.includes(t.tag);
              return (
                <button
                  key={t.tag}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    onChange({
                      tags: on ? filter.tags.filter((x) => x !== t.tag) : [...filter.tags, t.tag],
                    })
                  }
                  className={cn(
                    "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-sm transition-colors duration-(--duration-fast)",
                    on
                      ? "border-note-600 bg-accent-soft text-fg"
                      : "border-line-strong bg-surface text-muted hover:text-fg",
                  )}
                >
                  {t.tag}
                  <span className="tabular-nums opacity-70">{t.count}</span>
                </button>
              );
            })}
          </div>
        </Section>
      )}

      <Section title="Date">
        <Select
          small
          aria-label="Date field"
          value={filter.dateField}
          onChange={(e) => onChange({ dateField: e.target.value as Filter["dateField"] })}
          className="mb-2"
        >
          <option value="updated">Updated</option>
          <option value="created">Created</option>
          <option value="remind">Reminder</option>
        </Select>
        <div className="mb-2 grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm text-muted">
            From
            <input
              type="date"
              value={filter.from ? isoToLocalDate(filter.from) : ""}
              onChange={(e) => onChange({ from: localDateToIso(e.target.value) })}
              className="box-border h-8 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg tabular-nums hover:border-ink-400"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            To
            <input
              type="date"
              value={filter.to ? isoEndToLocalDate(filter.to) : ""}
              onChange={(e) => onChange({ to: localDateToIsoEnd(e.target.value) })}
              className="box-border h-8 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg tabular-nums hover:border-ink-400"
            />
          </label>
        </div>
        <Select
          small
          aria-label="Quick date range"
          value=""
          onChange={(e) => applyRange(e.target.value)}
        >
          <option value="" disabled>
            Quick range
          </option>
          <option value="any">Any time</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="year">This year</option>
        </Select>
      </Section>

      <Section title="Deleted notes">
        <Select
          small
          aria-label="Deleted notes"
          value={filter.deleted}
          onChange={(e) => onChange({ deleted: e.target.value as Filter["deleted"] })}
        >
          <option value="exclude">Hide</option>
          <option value="include">Include</option>
          <option value="only">Only deleted</option>
        </Select>
      </Section>

      {hasAnyFilter(filter) && (
        <Button
          variant="ghost"
          small
          className="-ml-2.5 self-start"
          onClick={() => onReset(resetFilters(filter))}
        >
          Reset filters
        </Button>
      )}
    </div>
  );
}
