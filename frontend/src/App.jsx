import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import ProtectedRoute from './components/ProtectedRoute';
import AdminLayout from './components/layout/AdminLayout';
import AnalystLayout from './components/layout/AnalystLayout';
import Login from './pages/Login';
import Register from './pages/Register';
import AnalystDashboard from './pages/AnalystDashboard';
import AdminDashboard from './pages/AdminDashboard';
import Events from './pages/Events';
import Attacks from './pages/Attacks';
import Blocked from './pages/Blocked';
import Intelligence from './pages/Intelligence';
import Analytics from './pages/Analytics';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import Profile from './pages/Profile';
import AdminUsers from './pages/AdminUsers';
import DetectionRules from './pages/DetectionRules';
import AdminAuditLogs from './pages/AdminAuditLogs';
import AdminSettings from './pages/AdminSettings';
import NotFound from './pages/NotFound';

function AdminRoutes() {
  return (
    <ProtectedRoute adminOnly>
      <AdminLayout />
    </ProtectedRoute>
  );
}

function AnalystRoutes() {
  return (
    <ProtectedRoute role="analyst">
      <AnalystLayout />
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/" element={<Login />} />
          <Route path="/register" element={<Register />} />

          <Route element={<AnalystRoutes />}>
            <Route path="/dashboard" element={<AnalystDashboard />} />
            <Route path="/events" element={<Events />} />
            <Route path="/attacks" element={<Attacks />} />
            <Route path="/blocked" element={<Blocked />} />
            <Route path="/intelligence" element={<Intelligence />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/settings" element={<Settings />} />
          </Route>

          <Route path="/admin" element={<AdminRoutes />}>
            <Route index element={<AdminDashboard />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="events" element={<Events />} />
            <Route path="attacks" element={<Attacks />} />
            <Route path="blocked" element={<Blocked />} />
            <Route path="intelligence" element={<Intelligence />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="reports" element={<Reports />} />
            <Route path="rules" element={<DetectionRules />} />
            <Route path="audit-logs" element={<AdminAuditLogs />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="profile" element={<Profile />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppProvider>
    </BrowserRouter>
  );
}
