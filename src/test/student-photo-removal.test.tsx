import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ updateStudent: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: () => React.ReactNode }) => ({ options, useParams: () => ({ name: "student-1" }) }),
  Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useNavigate: () => vi.fn(),
}));
vi.mock("@/lib/store", () => ({
  useStore: () => ({
    students: [{ id: "student-1", name: "Test Student", photo: { storageName: "f_abcdef", mime: "image/jpeg" } }],
    attendance: [], tutanaklar: [], takrirler: [], updateStudent: mocks.updateStudent,
  }),
}));
vi.mock("@/components/app/Sheet", () => ({ Sheet: () => null }));

import { Route } from "@/routes/talebe.$name";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("student photo removal confirmation", () => {
  it("changes no student data when removal is requested or cancelled", () => {
    const Profile = Route.options.component;
    if (!Profile) throw new Error("Missing profile component");
    render(<Profile />);
    fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı kaldır" }));
    expect(mocks.updateStudent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(mocks.updateStudent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı kaldır" }));
    expect(mocks.updateStudent).not.toHaveBeenCalled();
  });

  it("removes only the photo after explicit confirmation", () => {
    const Profile = Route.options.component;
    if (!Profile) throw new Error("Missing profile component");
    render(<Profile />);
    fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı kaldır" }));
    fireEvent.click(screen.getByRole("button", { name: "Evet, kaldır" }));
    expect(mocks.updateStudent).toHaveBeenCalledExactlyOnceWith("student-1", { photo: undefined });
  });
});