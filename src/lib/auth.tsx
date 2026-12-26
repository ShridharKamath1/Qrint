import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Shop, User } from '../types';
import { apiRequest, getStoredToken, setStoredToken } from './api';

interface AuthContextValue {
  user: User | null;
  shop: Shop | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  signup: (payload: {
    email: string;
    password: string;
    owner_name: string;
    shop_name: string;
    location: string;
  }) => Promise<User>;
  logout: () => void;
  setShop: (shop: Shop) => void;
  setUser: (user: User) => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  const refresh = useCallback(async () => {
    const currentToken = getStoredToken();
    if (!currentToken) {
      setUser(null);
      setShop(null);
      setToken(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<{ user: User; shop: Shop }>('/api/auth/me', { auth: true });
      setUser(res.user);
      setShop(res.shop);
      setToken(currentToken);
    } catch {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      setShop(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ token: string; user: User; shop: Shop | null }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
    setShop(res.shop);
    return res.user;
  }, []);

  const signup = useCallback(
    async (payload: {
      email: string;
      password: string;
      owner_name: string;
      shop_name: string;
      location: string;
    }) => {
      const res = await apiRequest<{ token: string; user: User; shop: Shop }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStoredToken(res.token);
      setToken(res.token);
      setUser(res.user);
      setShop(res.shop);
      return res.user;
    },
    []
  );

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setShop(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, shop, token, loading, login, signup, logout, setShop, setUser, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
