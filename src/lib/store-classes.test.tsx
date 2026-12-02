import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreProvider, useStore, type Student } from "./store";

const uploads = vi.hoisted(() => ({ sync: vi.fn(), migrate: vi.fn(), refs: vi.fn() }));
vi.mock("./attachments", () => ({ MIGRATED_KEY: "kuran-kursu-files-migrated-v1", syncAttachments: uploads.sync, migrateAttachments: uploads.migrate, registerRefs: uploads.refs }));

let store: ReturnType<typeof useStore> | undefined;
function Capture() { store = useStore(); return null; }
function current() { if (!store) throw new Error("Store not mounted"); return store; }
const student = (id: string, sinif: "ibtidai" | "ihzari"): Student => ({ id, sinif, group: sinif === "ihzari" ? "İhzari" : "İbtidai 1", name: id, age: "", city: "", startDate: "", guardian: "", phone: "", status: "İyi" });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  store = undefined;
  uploads.sync.mockResolvedValue(true);
  uploads.migrate.mockResolvedValue(undefined);
  localStorage.setItem("kuran-kursu-files-migrated-v1", "1");
  localStorage.setItem("kuran-kursu-active-group", "ibtidai");
  localStorage.setItem("kuran-kursu-store-v2", JSON.stringify({ students: [student("a", "ibtidai"), student("b", "ihzari")], tutanaklar: [], attendance: [], takrirler: [{ id: "day", date: "2026-11-10", results: { a: true, b: false } }] }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("store class isolation and attachment retries", () => {
  it("saves topics with the same day's results and restores each class after reopening", () => {
    const mounted = render(<StoreProvider><Capture /></StoreProvider>);
    act(() => current().saveTakrirTopic("2026-11-10", "Fıkıh"));
    act(() => current().setGroup("ihzari"));
    expect(current().takrirler[0]?.topics?.ihzari).toBeUndefined();
    act(() => current().saveTakrirTopic("2026-11-10", "Akaid"));
    expect(current().all.takrirler?.[0]).toMatchObject({ results: { a: true, b: false }, topics: { ibtidai: "Fıkıh", ihzari: "Akaid" } });
    mounted.unmount();
    render(<StoreProvider><Capture /></StoreProvider>);
    expect(current().takrirler[0]?.topics?.[current().group]).toBe("Akaid");
    act(() => current().setGroup("ibtidai"));
    expect(current().takrirler[0]?.topics?.[current().group]).toBe("Fıkıh");
  });
  it("keeps topics separated by date and supports empty topics and legacy days", () => {
    render(<StoreProvider><Capture /></StoreProvider>);
    expect(current().takrirler[0]?.topics?.ibtidai ?? "").toBe("");
    act(() => current().addTakrirDay("2026-11-11", "Hadis"));
    act(() => current().saveTakrirTopic("2026-11-10", ""));
    expect(current().takrirler.find((d) => d.date === "2026-11-10")?.topics?.ibtidai).toBe("");
    expect(current().takrirler.find((d) => d.date === "2026-11-11")?.topics?.ibtidai).toBe("Hadis");
    act(() => current().addTakrirDay("2026-11-12"));
    expect(current().takrirler.find((d) => d.date === "2026-11-12")).toMatchObject({ results: { a: false } });
  });
  it("removes only the deleted class's topic and keeps the other class's topic and results", () => {
    render(<StoreProvider><Capture /></StoreProvider>);
    act(() => current().saveTakrirTopic("2026-11-10", "Fıkıh"));
    act(() => current().setGroup("ihzari"));
    act(() => current().saveTakrirTopic("2026-11-10", "Akaid"));
    act(() => current().setGroup("ibtidai"));
    act(() => current().removeTakrirDay("2026-11-10"));
    expect(current().takrirler[0]).toEqual({ id: "day", date: "2026-11-10", results: { b: false }, topics: { ihzari: "Akaid" } });
    act(() => current().addTakrirDay("2026-11-10"));
    expect(current().takrirler[0]?.topics?.ibtidai).toBeUndefined();
  });
  it("deleting the viewed class's day preserves the other class's results", () => {
    render(<StoreProvider><Capture /></StoreProvider>);
    act(() => current().removeTakrirDay("2026-11-10"));
    expect(current().takrirler).toEqual([{ id: "day", date: "2026-11-10", results: { b: false } }]);
  });
  it("deleting a student removes their Takrir results from saved state", () => {
    render(<StoreProvider><Capture /></StoreProvider>);
    act(() => current().removeStudent("a"));
    expect(current().all.students.map((s) => s.id)).toEqual(["b"]);
    expect(current().takrirler[0]?.results).toEqual({ b: false });
    expect(JSON.parse(localStorage.getItem("kuran-kursu-store-v2") ?? "{}").takrirler[0].results).toEqual({ b: false });
  });
  it("saves missing class from the active tab and resets incompatible groups", () => {
    render(<StoreProvider><Capture /></StoreProvider>);
    const { id: _id, sinif: _sinif, ...input } = student("new", "ihzari");
    act(() => current().addStudent(input));
    expect(current().students.find((s) => s.name === "new")).toMatchObject({ sinif: "ibtidai", group: "Hazırlık" });
    act(() => current().updateStudent("a", { sinif: "ihzari" }));
    expect(current().all.students.find((s) => s.id === "a")).toMatchObject({ sinif: "ihzari", group: "İhzari" });
  });
  it("retries pending attachments when back online and every five minutes", async () => {
    render(<StoreProvider><Capture /></StoreProvider>);
    const first = uploads.sync.mock.calls.length;
    act(() => window.dispatchEvent(new Event("online")));
    expect(uploads.sync.mock.calls.length).toBe(first + 1);
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(uploads.sync.mock.calls.length).toBe(first + 2);
  });
  it("attaching a file immediately starts storage sync", () => {
    render(<StoreProvider><Capture /></StoreProvider>);
    act(() => current().addTutanak({ studentId: "a", title: "t", tag: "t", date: "2026-11-10", body: "", positive: false, signed: false, docId: "file" }));
    expect(uploads.sync).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ docId: "file" })]), expect.any(Function));
  });
});