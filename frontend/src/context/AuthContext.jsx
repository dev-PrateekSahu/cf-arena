import { createContext, useContext, useEffect, useState, useCallback } from "react";
import {
  apiRequest,
  getStoredToken,
  setStoredToken,
  clearStoredToken,
} from "../lib/api";
import { connectSocket, disconnectSocket } from "../lib/socket";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [activeMatchId, setActiveMatchId] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    clearStoredToken();
    disconnectSocket();
    setUser(null);
    setActiveMatchId(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setActiveMatchId(null);
      setLoading(false);
      return null;
    }

    try {
      const data = await apiRequest("/api/users/me");
      setUser(data.user);
      setActiveMatchId(data.activeMatchId || null);
      connectSocket(token);
      return data.user;
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        logout();
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async ({ email, password }) => {
    const data = await apiRequest("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });

    if (!data?.token) {
      throw new Error("Login response did not include a token");
    }

    setStoredToken(data.token);
    connectSocket(data.token);
    await refreshUser();
    return data;
  };

  const signup = async ({ username, email, password }) => {
    const data = await apiRequest("/api/auth/signup", {
      method: "POST",
      body: { username, email, password },
    });

    if (data?.token) {
      setStoredToken(data.token);
      connectSocket(data.token);
      await refreshUser();
      return data;
    }

    // Fallback if signup doesn't return a JWT directly
    return login({ email, password });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        activeMatchId,
        loading,
        login,
        signup,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}