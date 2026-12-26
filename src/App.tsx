import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './lib/auth';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { CustomerShopPage } from './pages/CustomerShopPage';
import { OrderTrackingPage } from './pages/OrderTrackingPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminShopsPage } from './pages/admin/AdminShopsPage';
import { AdminMaintenancePage } from './pages/admin/AdminMaintenancePage';

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500 gap-2 text-sm">
      <Loader2 className="h-4 w-4 animate-spin" /> Loading Qrint...
    </div>
  );
}

function ProtectedDashboard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'super_admin') return <Navigate to="/admin" replace />;
  return <>{children}</>;
}

function ProtectedAdmin({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'super_admin') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) {
    return <Navigate to={user.role === 'super_admin' ? '/admin' : '/dashboard'} replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route
            path="/login"
            element={
              <GuestOnly>
                <AuthPage mode="login" />
              </GuestOnly>
            }
          />
          <Route
            path="/signup"
            element={
              <GuestOnly>
                <AuthPage mode="signup" />
              </GuestOnly>
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedDashboard>
                <DashboardPage />
              </ProtectedDashboard>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedAdmin>
                <AdminOverviewPage />
              </ProtectedAdmin>
            }
          />
          <Route
            path="/admin/shops"
            element={
              <ProtectedAdmin>
                <AdminShopsPage />
              </ProtectedAdmin>
            }
          />
          <Route
            path="/admin/maintenance"
            element={
              <ProtectedAdmin>
                <AdminMaintenancePage />
              </ProtectedAdmin>
            }
          />
          <Route path="/shop/:slug" element={<CustomerShopPage />} />
          <Route path="/order/:orderId" element={<OrderTrackingPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
export default App;
