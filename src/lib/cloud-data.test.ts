import { describe, expect, it } from "vitest";
import { describeCounts, describeSnapshot, isEmptySnapshot, mergeSnapshots, sameSnapshot, snapshotCounts, toSnapshot } from "./cloud-data";

const students = [{ id: "a", name: "Ahmet", sinif: "ihzari" }];
const attendance = [{ id: "x", studentId: "a", date: "2026-11-08", vakitler: ["sabah"], ders: true, durum: "normal" }];
const tutanaklar = [{ id: "t1", studentId: "a", title: "Ders", tag: "Ödev", date: "2026-11-08", body: "", positive: true, signed: false }];
const takrirler = [{ id: "d1", date: "2026-11-08", results: { a: true } }];

describe("three-way shared merge", () => {
  it.each(["students", "tutanaklar", "attendance"] as const)("keeps remote %s edits unless the same ID changed locally", (list) => {
    const known = toSnapshot({ [list]: [{ id: "a", value: "old" }, { id: "b", value: "old" }] });
    const remote = toSnapshot({ [list]: [{ id: "a", value: "A's change" }, { id: "b", value: "remote" }, { id: "remote-only" }] });
    const local = toSnapshot({ [list]: [{ id: "a", value: "old" }, { id: "b", value: "B's change" }, { id: "local-only" }] });
    expect(mergeSnapshots(remote, local, known)[list]).toEqual([{ id: "a", value: "A's change" }, { id: "b", value: "B's change" }, { id: "remote-only" }, { id: "local-only" }]);
  });

  it.each(["students", "tutanaklar", "attendance"] as const)("tombstones deleted %s IDs and never resurrects them from an old device", (list) => {
    const known = toSnapshot({ [list]: [{ id: "gone" }, { id: "keep" }] });
    const local = toSnapshot({ [list]: [{ id: "keep" }] });
    const saved = mergeSnapshots(known, local, known);
    expect(saved.deletedIds?.[list]).toEqual(["gone"]);
    expect(saved[list]).toEqual([{ id: "keep" }]);
    const staleSave = mergeSnapshots(saved, known, known);
    expect(staleSave[list]).toEqual([{ id: "keep" }]);
    expect(staleSave.deletedIds?.[list]).toEqual(["gone"]);
  });

  it("unions deletion metadata through snapshot round trips", () => {
    const remote = toSnapshot({ deletedIds: { students: ["a"] } });
    const local = toSnapshot({ deletedIds: { students: ["b"] } });
    const known = toSnapshot({ deletedIds: { students: ["c"] } });
    expect(toSnapshot(mergeSnapshots(remote, local, known)).deletedIds?.students).toEqual(["a", "b", "c"]);
  });

  it("merges Takrir cells and topics within a day without overwriting the other class", () => {
    const known = toSnapshot({ takrirler: [{ id: "day", date: "2026-12-03", results: { a: false, b: false }, topics: { ibtidai: "old", ihzari: "old" } }] });
    const remote = toSnapshot({ takrirler: [{ id: "day", date: "2026-12-03", results: { a: true, b: false }, topics: { ibtidai: "A's topic", ihzari: "old" } }] });
    const local = toSnapshot({ takrirler: [{ id: "day", date: "2026-12-03", results: { a: false, b: true }, topics: { ibtidai: "old", ihzari: "B's topic" } }] });
    expect(mergeSnapshots(remote, local, known).takrirler).toEqual([{ id: "day", date: "2026-12-03", results: { a: true, b: true }, topics: { ibtidai: "A's topic", ihzari: "B's topic" } }]);
  });

  it("unions independently created Takrir days by date and keeps explicit groups separate", () => {
    const remote = toSnapshot({ takrirler: [{ id: "A", date: "2026-12-03", results: { a: true } }, { id: "g1", date: "2026-12-04", group: "ibtidai", results: { a: true } }] });
    const local = toSnapshot({ takrirler: [{ id: "B", date: "2026-12-03", results: { b: true } }, { id: "g2", date: "2026-12-04", group: "ihzari", results: { b: false } }] });
    expect(mergeSnapshots(remote, local, toSnapshot(null)).takrirler).toEqual([{ id: "A", date: "2026-12-03", results: { a: true, b: true } }, { id: "g1", date: "2026-12-04", group: "ibtidai", results: { a: true } }, { id: "g2", date: "2026-12-04", group: "ihzari", results: { b: false } }]);
  });

  it("keeps deleted class results and topics deleted after another device saves", () => {
    const known = toSnapshot({ takrirler: [{ id: "day", date: "2026-12-03", results: { a: true, b: true }, topics: { ibtidai: "A", ihzari: "B" } }] });
    const local = toSnapshot({ takrirler: [{ id: "day", date: "2026-12-03", results: { b: true }, topics: { ihzari: "B" } }] });
    const saved = mergeSnapshots(known, local, known);
    expect(mergeSnapshots(saved, known, known).takrirler).toEqual(local.takrirler);
    expect(saved.deletedIds?.takrirler?.length).toBe(2);
  });

  it("does not bring back a whole deleted day or a deleted student's results", () => {
    const known = toSnapshot({ students: [{ id: "a" }], takrirler: [{ id: "day", date: "2026-12-03", results: { a: true } }] });
    const saved = mergeSnapshots(known, toSnapshot(null), known);
    expect(saved.deletedIds?.takrirler).toContain("day");
    expect(mergeSnapshots(saved, known, known).takrirler).toEqual([]);
  });

  it("does not mistake saveDay's unchanged regenerated row for a local attendance edit", () => {
    const known = toSnapshot({ attendance: [{ id: "old-a", studentId: "a", date: "2026-12-03", vakitler: [], ders: false }, { id: "old-b", studentId: "b", date: "2026-12-03", vakitler: [], ders: false }] });
    const remote = toSnapshot({ attendance: [{ id: "A-a", studentId: "a", date: "2026-12-03", vakitler: ["sabah"], ders: false }, { id: "A-b", studentId: "b", date: "2026-12-03", vakitler: [], ders: false }] });
    const local = toSnapshot({ attendance: [{ id: "B-a", studentId: "a", date: "2026-12-03", vakitler: [], ders: false }, { id: "B-b", studentId: "b", date: "2026-12-03", vakitler: ["ogle"], ders: false }] });
    expect(mergeSnapshots(remote, local, known).attendance).toEqual([...remote.attendance, local.attendance[1]]);
  });

  it("preserves the first mark of a day when another device creates blank rows for untouched students", () => {
    const remote = toSnapshot({ attendance: [{ id: "A-a", studentId: "a", date: "2026-12-03", vakitler: ["Sabah"], ders: false, durum: "normal" }, { id: "A-b", studentId: "b", date: "2026-12-03", vakitler: [], ders: false, durum: "normal" }] });
    const local = toSnapshot({ attendance: [{ id: "B-a", studentId: "a", date: "2026-12-03", vakitler: [], ders: false, durum: "normal" }, { id: "B-b", studentId: "b", date: "2026-12-03", vakitler: ["Öğle"], ders: false, durum: "normal" }] });
    expect(mergeSnapshots(remote, local, toSnapshot(null)).attendance).toEqual([...remote.attendance, local.attendance[1]]);
  });
});

describe("toSnapshot", () => {
  it("keeps every list and fills in the missing ones", () => {
    const s = toSnapshot({ students, attendance });
    expect(s.students).toHaveLength(1);
    expect(s.attendance).toHaveLength(1);
    expect(s.tutanaklar).toEqual([]);
    expect(s.takrirler).toEqual([]);
  });

  it("survives a null state", () => {
    expect(isEmptySnapshot(toSnapshot(null))).toBe(true);
  });
});

describe("sameSnapshot", () => {
  it("says the cloud and the device match even when the database reordered keys", () => {
    const device = toSnapshot({ students, attendance, tutanaklar, takrirler });
    const cloud = toSnapshot({ takrirler, tutanaklar, attendance, students: [{ name: "Ahmet", sinif: "ihzari", id: "a" }] });
    expect(sameSnapshot(device, cloud)).toBe(true);
  });

  it("notices a changed record", () => {
    const device = toSnapshot({ students, attendance, tutanaklar, takrirler });
    const cloud = toSnapshot({ students: [{ id: "a", name: "Mehmet", sinif: "ihzari" }], attendance, tutanaklar, takrirler });
    expect(sameSnapshot(device, cloud)).toBe(false);
  });

  it("notices an extra attendance row", () => {
    const device = toSnapshot({ students, attendance, tutanaklar, takrirler });
    const cloud = toSnapshot({ students, attendance: [...attendance, { ...attendance[0], id: "y", date: "2026-11-07" }], tutanaklar, takrirler });
    expect(sameSnapshot(device, cloud)).toBe(false);
  });
});

describe("describeSnapshot", () => {
  it("counts talebe, yoklama days, tutanak and takrir", () => {
    const s = toSnapshot({ students, attendance: [...attendance, { ...attendance[0], id: "y", date: "2026-11-07" }], tutanaklar, takrirler });
    expect(describeSnapshot(s)).toBe("1 talebe, 2 günlük yoklama, 1 tutanak, 1 takrir");
  });

  it("counts the lists it is given", () => {
    expect(snapshotCounts(toSnapshot({ students, attendance, tutanaklar, takrirler }))).toEqual({ students: 1, tutanaklar: 1, attendance: 1, takrirler: 1, days: 1 });
  });

  it("describes counts without needing the records themselves", () => {
    expect(describeCounts(snapshotCounts(toSnapshot({ students, attendance: [...attendance, { ...attendance[0], id: "y", date: "2026-11-07" }], tutanaklar, takrirler })))).toBe("1 talebe, 2 günlük yoklama, 1 tutanak, 1 takrir");
  });
});
