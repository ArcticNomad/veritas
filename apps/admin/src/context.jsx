import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AdminCtx = createContext(null);
export const useAdmin = () => useContext(AdminCtx);

export function AdminProvider({ children }) {
  const [admin, setAdmin] = useState(undefined); // undefined = loading
  useEffect(() => { api.get('/auth/me').then((d) => setAdmin(d.admin)).catch(() => setAdmin(null)); }, []);
  const logout = useCallback(async () => { await api.post('/auth/logout').catch(() => {}); setAdmin(null); }, []);
  return <AdminCtx.Provider value={{ admin, setAdmin, logout }}>{children}</AdminCtx.Provider>;
}
