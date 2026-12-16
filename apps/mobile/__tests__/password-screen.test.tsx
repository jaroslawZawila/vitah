import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import PasswordScreen from "../app/password";
import { api } from "../lib/api";

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockParams: { required?: string } = {};
const mockSignOut = jest.fn();
const mockReplaceToken = jest.fn();
jest.mock("../lib/auth", () => ({
  useAuth: () => ({ token: "tok", signOut: mockSignOut, replaceToken: mockReplaceToken }),
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace }),
  useLocalSearchParams: () => mockParams,
  Redirect: () => null,
}));
jest.mock("../lib/api", () => ({ api: { changePassword: jest.fn() } }));

function fill(current: string, next: string, repeat = next) {
  fireEvent.changeText(screen.getByLabelText("CONTRASEÑA ACTUAL"), current);
  fireEvent.changeText(screen.getByLabelText("NUEVA CONTRASEÑA"), next);
  fireEvent.changeText(screen.getByLabelText("REPETIR NUEVA CONTRASEÑA"), repeat);
}
const save = () => fireEvent.press(screen.getByRole("button", { name: "GUARDAR" }));

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

describe("PasswordScreen", () => {
  it("rates the new password as it's typed", () => {
    render(<PasswordScreen />);

    fireEvent.changeText(screen.getByLabelText("NUEVA CONTRASEÑA"), "CasaNordica26");

    expect(screen.getByText("Seguridad alta")).toBeOnTheScreen();
  });

  it.each([
    ["missing fields", ["", "CasaNordica26"], /Rellena los tres campos/],
    ["a weak password", ["vitah2026", "casanordica"], /no cumple los requisitos/],
    ["a mismatch", ["vitah2026", "CasaNordica26", "CasaNordica27"], /no coinciden/],
  ])("checks %s before sending", (_name, [current, next, repeat], message) => {
    render(<PasswordScreen />);

    fill(current!, next!, repeat);
    save();

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it("changes the password and goes back", async () => {
    jest.mocked(api.changePassword).mockResolvedValue({ ok: true, data: { success: true } });
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    render(<PasswordScreen />);

    fill("vitah2026", "CasaNordica26");
    save();

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(api.changePassword).toHaveBeenCalledWith("tok", "vitah2026", "CasaNordica26");
    expect(alert).toHaveBeenCalledWith("Contraseña actualizada");
  });

  it("keeps this phone signed in with the fresh token", async () => {
    jest
      .mocked(api.changePassword)
      .mockResolvedValue({ ok: true, data: { success: true, token: "fresh" } });
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    render(<PasswordScreen />);

    fill("vitah2026", "CasaNordica26");
    save();

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockReplaceToken).toHaveBeenCalledWith("fresh");
  });

  it("says when there were too many wrong attempts", async () => {
    jest.mocked(api.changePassword).mockResolvedValue({ ok: false, error: "too_many_attempts" });
    render(<PasswordScreen />);

    fill("nope", "CasaNordica26");
    save();

    expect(await screen.findByRole("alert")).toHaveTextContent(/Demasiados intentos fallidos/);
  });

  it("says when the current password is wrong", async () => {
    jest.mocked(api.changePassword).mockResolvedValue({ ok: false, error: "wrong_password" });
    render(<PasswordScreen />);

    fill("nope", "CasaNordica26");
    save();

    expect(await screen.findByRole("alert")).toHaveTextContent("La contraseña actual no es correcta.");
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("says when the connection fails", async () => {
    jest.mocked(api.changePassword).mockResolvedValue({ ok: false, error: "network_error" });
    render(<PasswordScreen />);

    fill("vitah2026", "CasaNordica26");
    save();

    expect(await screen.findByRole("alert")).toHaveTextContent(/Comprueba tu conexión/);
  });

  it("signs out when the session is no longer valid", async () => {
    jest.mocked(api.changePassword).mockResolvedValue({ ok: false, error: "unauthorized" });
    render(<PasswordScreen />);

    fill("vitah2026", "CasaNordica26");
    save();

    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
  });

  it("is the first screen while the password is the one staff set: no way back, and the app opens once saved", async () => {
    mockParams = { required: "1" };
    jest.mocked(api.changePassword).mockResolvedValue({ ok: true, data: { success: true, token: "fresh" } });
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    render(<PasswordScreen />);

    expect(screen.getByText(/Tu equipo de ViTAH creó la contraseña/)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Volver" })).toBeNull();
    fill("vitah2026", "CasaNordica26");
    save();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(mockReplaceToken).toHaveBeenCalledWith("fresh");
    expect(mockBack).not.toHaveBeenCalled();
  });
});
