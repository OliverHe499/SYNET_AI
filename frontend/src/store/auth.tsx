import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from '../api/client';

export interface User {
  id: number;
  email: string;
  role: 'user' | 'admin';
  credits: number;
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string, captcha: { id: string; text: string }) => Promise<void>;
  register: (
    email: string,
    password: string,
    confirmPassword: string,
    opts: { emailCode?: string; captcha?: { id: string; text: string } }
  ) => Promise<void>;
  logout: () => void;
  setCredits: (c: number) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>(null!);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (getToken()) {
        try {
          const { user } = await api.get('/auth/me');
          setUser(user);
        } catch {
          setToken(null);
        }
      }
      setLoading(false);
    })();
  }, []);

  const login = async (email: string, password: string, captcha: { id: string; text: string }) => {
    const { token, user } = await api.post('/auth/login', {
      email, password, captchaId: captcha.id, captchaText: captcha.text,
    });
    setToken(token);
    setUser(user);
  };

  const register = async (
    email: string,
    password: string,
    confirmPassword: string,
    opts: { emailCode?: string; captcha?: { id: string; text: string } }
  ) => {
    const { token, user } = await api.post('/auth/register', {
      email, password, confirmPassword,
      emailCode: opts.emailCode,
      captchaId: opts.captcha?.id, captchaText: opts.captcha?.text,
    });
    setToken(token);
    setUser(user);
  };

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  const setCredits = (c: number) => setUser((u) => (u ? { ...u, credits: c } : u));

  const refresh = async () => {
    const { user } = await api.get('/auth/me');
    setUser(user);
  };

  return (
    <Ctx.Provider value={{ user, loading, login, register, logout, setCredits, refresh }}>
      {children}
    </Ctx.Provider>
  );
}
