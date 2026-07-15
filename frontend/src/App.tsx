import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './store/auth';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import MainPage from './pages/MainPage';
import AdminPage from './pages/AdminPage';
import ShuluFilmPage from './pages/ShuluFilmPage';

export default function App() {
  const { user, loading } = useAuth();

  if (loading) return <div className="center-screen">加载中…</div>;

  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/shulu-film" element={<ShuluFilmPage />} />
      <Route path="/shulu-film/:projectCode" element={<ShuluFilmPage />} />
      <Route path="/shulu-film/:projectCode/assets/canvas/:canvasId" element={<ShuluFilmPage />} />
      <Route path="/shulu-film/:projectCode/:projectView" element={<ShuluFilmPage />} />
      <Route path="/login" element={user ? <Navigate to="/app" /> : <LoginPage />} />
      <Route path="/app" element={user ? <MainPage /> : <Navigate to="/login" />} />
      <Route
        path="/admin"
        element={user?.role === 'admin' ? <AdminPage /> : <Navigate to={user ? '/app' : '/login'} />}
      />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}
