import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory } from "@tanstack/history";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { studentPhotoUrl } from "@/lib/student-photo";

const mocks = vi.hoisted(() => ({ router: {} as { history?: ReturnType<typeof createMemoryHistory> } }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => mocks.router }));

import { StudentPhotoViewer } from "./StudentPhotoViewer";

beforeEach(() => { mocks.router.history = createMemoryHistory({ initialEntries: ["/", "/talebe/student-1"] }); });
afterEach(cleanup);

function mount() {
  const onClose = vi.fn();
  render(<StudentPhotoViewer name="Test Student" storageName="f_abcdef" onClose={onClose} />);
  return onClose;
}

describe("student photo viewer", () => {
  it("loads the original public image without changing student data or page URL", () => {
    mount();
    const image = screen.getByRole("img", { name: "Test Student fotoğrafı" });
    expect(image.getAttribute("src")).toBe(studentPhotoUrl("f_abcdef"));
    expect(mocks.router.history?.location.pathname).toBe("/talebe/student-1");
    fireEvent.load(image);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the viewer open when the photo itself is tapped", () => {
    const onClose = mount();
    fireEvent.click(screen.getByRole("img", { name: "Test Student fotoğrafı" }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(["close", "outside", "Escape", "Back"])("dismisses with %s without leaving the profile", async (method) => {
    const onClose = mount();
    if (method === "close") fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    if (method === "outside") fireEvent.click(screen.getByRole("dialog"));
    if (method === "Escape") fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    if (method === "Back") mocks.router.history?.back();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(mocks.router.history?.location.pathname).toBe("/talebe/student-1");
  });
});