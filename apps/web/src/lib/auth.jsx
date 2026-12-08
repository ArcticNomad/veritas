import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';
import { resetSocket } from './socket.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out

  useEffect(() => {
    api.get('/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null));
  }, []);

  const login = useCallback(async (email, password) => {
    const d = await api.post('/auth/login', { email, password });
    resetSocket();
    setUser(d.user);
    return d.user;
  }, []);

  const register = useCallback(async (payload) => {
    const d = await api.post('/auth/register', payload);
    resetSocket();
    setUser(d.user);
    return d.user;
  }, []);

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => {});
    resetSocket();
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    const d = await api.get('/auth/me').catch(() => ({ user: null }));
    setUser(d.user);
    return d.user;
  }, []);

  return <AuthCtx.Provider value={{ user, login, register, logout, refresh, setUser }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
