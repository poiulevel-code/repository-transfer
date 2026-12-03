/** What a cloud backup holds: the same four lists the device keeps locally. */
export type Snapshot = {
  students: unknown[];
  tutanaklar: unknown[];
  attendance: unknown[];
  takrirler: unknown[];
  deletedIds?: Partial<Record<"students" | "tutanaklar" | "attendance" | "takrirler", string[]>>;
};

/** Anything shaped like the device's state; the lists are copied as they are. */
export type SnapshotInput = {
  students?: unknown[];
  tutanaklar?: unknown[];
  attendance?: unknown[];
  takrirler?: unknown[];
  deletedIds?: Snapshot["deletedIds"];
};

export type SnapshotCounts = { students: number; tutanaklar: number; attendance: number; takrirler: number; days: number };

/** Device state -> cloud backup shape (missing lists become empty ones). */
export function toSnapshot(s: SnapshotInput | null | undefined): Snapshot {
  return {
    students: s?.students ?? [],
    tutanaklar: s?.tutanaklar ?? [],
    attendance: s?.attendance ?? [],
    takrirler: s?.takrirler ?? [],
    ...(s?.deletedIds ? { deletedIds: s.deletedIds } : {}),
  };
}

export function snapshotCounts(s: Partial<Snapshot> | null | undefined): SnapshotCounts {
  return {
    students: s?.students?.length ?? 0,
    tutanaklar: s?.tutanaklar?.length ?? 0,
    attendance: s?.attendance?.length ?? 0,
    takrirler: s?.takrirler?.length ?? 0,
    days: new Set((s?.attendance ?? []).map((r) => (r as { date?: string })?.date)).size,
  };
}

export function isEmptySnapshot(s: Partial<Snapshot> | null | undefined): boolean {
  const c = snapshotCounts(s);
  return !c.students && !c.tutanaklar && !c.attendance && !c.takrirler;
}

/** JSON with object keys in a fixed order, so a round trip through the database still compares equal. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return `{${entries.map(([k, val]) => `${JSON.stringify(k)}:${canonical(val)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** True when both sides hold exactly the same records, whatever order the database returned them in. */
export function sameSnapshot(a: Partial<Snapshot> | null | undefined, b: Partial<Snapshot> | null | undefined): boolean {
  return canonical(toSnapshot(a)) === canonical(toSnapshot(b));
}

/** "3 talebe, 12 günlük yoklama, 4 tutanak, 2 takrir" for confirm dialogs. */
export function describeCounts(c: SnapshotCounts): string {
  return `${c.students} talebe, ${c.days} günlük yoklama, ${c.tutanaklar} tutanak, ${c.takrirler} takrir`;
}

export function describeSnapshot(s: Partial<Snapshot> | null | undefined): string {
  return describeCounts(snapshotCounts(s));
}

const lists = ["students", "tutanaklar", "attendance", "takrirler"] as const;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? value as Record<string, unknown> : {};
const idOf = (value: unknown): string => String(record(value)["id"] ?? "");
const dayKey = (value: unknown): string => {
  const day = record(value);
  return JSON.stringify([day["date"] ?? day["id"], day["group"] ?? day["sinif"] ?? ""]);
};
const fieldKey = (day: unknown, field: string, key: string): string =>
  JSON.stringify([dayKey(day), field, key]);

/** Three-way merge: only edits relative to this device's last known copy win locally. */
export function mergeSnapshots(remote: Snapshot, local: Snapshot, known?: Snapshot | null): Snapshot {
  const deletedIds: NonNullable<Snapshot["deletedIds"]> = {};
  for (const list of lists) {
    const deleted = new Set([
      ...remote.deletedIds?.[list] ?? [], ...local.deletedIds?.[list] ?? [], ...known?.deletedIds?.[list] ?? [],
    ]);
    if (known) {
      const localIds = new Set(local[list].map(idOf));
      for (const old of known[list]) {
        if (!localIds.has(idOf(old)) && list !== "takrirler") deleted.add(idOf(old));
      }
    }
    if (deleted.size) deletedIds[list] = [...deleted].sort();
  }
  const join = (list: "students" | "tutanaklar" | "attendance") => {
    const previous = new Map(known?.[list].map((r) => [idOf(r), r]));
    const merged = new Map(remote[list].map((r) => [idOf(r), r]));
    for (const row of local[list]) {
      const id = idOf(row);
      if (!merged.has(id) || (known && canonical(row) !== canonical(previous.get(id)))) merged.set(id, row);
    }
    const deleted = new Set(deletedIds[list]);
    return [...merged.values()].filter((row) => !deleted.has(idOf(row)));
  };

  // saveDay regenerates row IDs, including untouched students. Such an unchanged
  // replacement is not an edit and must not mask another device's newer mark.
  const attendanceKey = (row: unknown) => JSON.stringify([record(row)["studentId"], record(row)["date"]]);
  const attendanceValue = (row: unknown) => {
    const { id: _id, ...value } = record(row);
    return canonical(value);
  };
  const unchangedReplacements = new Set<string>();
  const oldAttendance = new Map(known?.attendance.map((row) => [attendanceKey(row), row]));
  for (const row of local.attendance) {
    const old = oldAttendance.get(attendanceKey(row));
    const value = record(row);
    const unchanged = old ? attendanceValue(old) === attendanceValue(row)
      : Array.isArray(value["vakitler"]) && !value["vakitler"].length && value["ders"] === false
        && (value["durum"] === "normal" || value["durum"] === undefined) && !Object.keys(record(value["durumlar"])).length;
    if (known && value["studentId"] && value["date"] && (!old || idOf(old) !== idOf(row)) && unchanged
      && remote.attendance.some((r) => attendanceKey(r) === attendanceKey(row))) {
      unchangedReplacements.add(idOf(row));
      const alreadyDeleted = [
        ...remote.deletedIds?.attendance ?? [], ...local.deletedIds?.attendance ?? [], ...known?.deletedIds?.attendance ?? [],
      ].includes(idOf(old));
      if (old && !alreadyDeleted) deletedIds.attendance = deletedIds.attendance?.filter((id) => id !== idOf(old)) ?? [];
    }
  }
  const attendance = join("attendance").filter((row) => !unchangedReplacements.has(idOf(row)));

  const days = new Map(remote.takrirler.map((day) => [dayKey(day), day]));
  const localDays = new Map(local.takrirler.map((day) => [dayKey(day), day]));
  const oldDays = new Map(known?.takrirler.map((day) => [dayKey(day), day]));
  const deletedDays = new Set(deletedIds.takrirler);
  // Current records share a date across classes. Tombstone individual results
  // and topics too, so deleting one class never resurrects it or deletes another.
  for (const [key, old] of oldDays) {
    const current = localDays.get(key);
    if (!current) deletedDays.add(idOf(old));
    for (const field of ["results", "topics"]) {
      const currentFields = record(record(current)[field]);
      for (const student of Object.keys(record(record(old)[field]))) {
        if (!(student in currentFields)) deletedDays.add(fieldKey(old, field, student));
      }
    }
  }
  for (const [key, day] of localDays) if (!days.has(key)) days.set(key, day);
  const takrirler: unknown[] = [];
  for (const [key, day] of days) {
    const localDay = localDays.get(key);
    const old = oldDays.get(key);
    const merged = { ...record(day) };
    for (const field of ["results", "topics"]) {
      const remoteFields = record(record(day)[field]);
      const localFields = record(record(localDay)[field]);
      const oldFields = record(record(old)[field]);
      const values = { ...remoteFields };
      for (const [student, value] of Object.entries(localFields)) {
        if (!(student in values) || (known && canonical(value) !== canonical(oldFields[student]))) values[student] = value;
      }
      for (const student of Object.keys(values)) {
        if (deletedDays.has(fieldKey(day, field, student))
          || (field === "results" && deletedIds.students?.includes(student))) delete values[student];
      }
      if (field === "results" || Object.keys(values).length || field in merged || field in record(localDay)) merged[field] = values;
    }
    // A deleted shared day may still contain the other class's new results.
    if (!deletedDays.has(idOf(day)) || Object.keys(record(merged["results"])).length) takrirler.push(merged);
  }
  if (deletedDays.size) deletedIds.takrirler = [...deletedDays].sort();
  for (const list of lists) if (!deletedIds[list]?.length) delete deletedIds[list];
  return {
    students: join("students"),
    tutanaklar: join("tutanaklar"),
    attendance,
    takrirler,
    ...(Object.keys(deletedIds).length ? { deletedIds } : {}),
  };
}
