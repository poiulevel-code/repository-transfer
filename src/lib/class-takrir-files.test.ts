import { describe, expect, it } from "vitest";
import { createTakrirDay, removeStudentTakrir, removeTakrirForStudents, takrirDayCounts } from "./takrir";
import { groupForClass, normalizeStudentForClass } from "./groups";
import { isValidStorageName, newStorageName, pendingFileIds } from "./attachments";

describe("takrir per group", () => {
  const days = createTakrirDay(createTakrirDay([], "d1", "2026-11-10", ["a1", "a2"]), "d2", "2026-11-10", ["b1"]);

  it("second group can add its students to the same day", () => {
    expect(days).toHaveLength(1);
    expect(Object.keys(days[0]?.results ?? {}).sort()).toEqual(["a1", "a2", "b1"]);
  });

  it("deleting one group's day keeps the other group's records", () => {
    const left = removeTakrirForStudents(days, "2026-11-10", ["a1", "a2"]);
    expect(left[0]?.results).toEqual({ b1: false });
  });

  it("deleting a student removes their takrir results", () => {
    const left = removeStudentTakrir(days, "a1");
    expect(left[0]?.results).toEqual({ a2: false, b1: false });
  });

  it("counts only the viewed group's students", () => {
    const d = { id: "x", date: "2026-11-10", results: { a1: true, a2: false, b1: true } };
    expect(takrirDayCounts(d, ["a1", "a2"])).toEqual({ verdi: 1, vermedi: 1 });
  });
});

describe("class is the source of truth", () => {
  it("İhzari class only allows İhzari group", () => {
    expect(groupForClass("İbtidai 1", "ihzari")).toBe("İhzari");
  });
  it("İbtidai class resets İhzari group", () => {
    expect(groupForClass("İhzari", "ibtidai")).toBe("Hazırlık");
  });
  it("missing class uses the active tab's class", () => {
    expect(normalizeStudentForClass({ group: "İbtidai 2" }, "ibtidai")).toEqual({ group: "İbtidai 2", sinif: "ibtidai" });
  });
});

describe("storage file names", () => {
  it("are f_ plus lowercase letters/digits, no extension", () => {
    const n = newStorageName();
    expect(isValidStorageName(n)).toBe(true);
    expect(isValidStorageName("f_abc.jpg")).toBe(false);
    expect(isValidStorageName("f_abc")).toBe(false);
  });
  it("only attachments without a storage reference are pending", () => {
    const ref = { id: "p1", storageName: "f_aaaaaa", name: "a.jpg", mime: "image/jpeg", size: 1 };
    expect(pendingFileIds({ id: "t", photoId: "p1", docId: "d1", files: { p1: ref } })).toEqual(["d1"]);
  });
});
