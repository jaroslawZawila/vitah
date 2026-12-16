import { render } from "@testing-library/react-native";
import AppLayout from "../app/(app)/_layout";

// The signed-in layout: where it sends the client before any screen.

let mockAuth: { token: string | null; user: { mustChangePassword?: boolean } | null; isLoading: boolean };
const mockRedirect = jest.fn();
jest.mock("../lib/auth", () => ({ useAuth: () => mockAuth }));
jest.mock("expo-router", () => {
  const Stack = () => null;
  return {
    Redirect: ({ href }: { href: unknown }) => {
      mockRedirect(href);
      return null;
    },
    Stack,
  };
});
const pass = ({ children }: { children: React.ReactNode }) => children;
jest.mock("../lib/documents", () => ({ DocumentsProvider: pass }));
jest.mock("../lib/use-photos", () => ({ PhotosProvider: pass }));
jest.mock("../lib/use-project", () => ({ ProjectProvider: pass, useProject: () => ({ select: jest.fn() }) }));
jest.mock("../lib/use-obra", () => ({ ObraProvider: pass }));
jest.mock("../lib/live-updates", () => ({ LiveUpdates: () => null }));
jest.mock("../lib/push", () => ({ usePushNotifications: jest.fn() }));
jest.mock("../lib/i18n", () => ({ useI18n: () => ({ language: "es" }) }));

beforeEach(() => jest.clearAllMocks());

describe("AppLayout", () => {
  it("sends a signed-out phone to sign in", () => {
    mockAuth = { token: null, user: null, isLoading: false };
    render(<AppLayout />);
    expect(mockRedirect).toHaveBeenCalledWith("/sign-in");
  });

  it("asks for a new password first while it is the one staff set", () => {
    mockAuth = { token: "t", user: { mustChangePassword: true }, isLoading: false };
    render(<AppLayout />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: "/password", params: { required: "1" } });
  });

  it("opens the app otherwise, also for a session from an older server that says nothing", () => {
    mockAuth = { token: "t", user: {}, isLoading: false };
    render(<AppLayout />);
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
