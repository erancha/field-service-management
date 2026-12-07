// The app's providers, shell and routes, mounted by App under a BrowserRouter.
import { Routes, Route } from 'react-router-dom'
import { HomePage } from './pages/HomePage.tsx'
import { ProfilePage } from './pages/ProfilePage.tsx'
import { AuthProvider } from './features/auth/AuthProvider.tsx'
import { AppShell } from './features/layout/AppShell.tsx'

export function AppRoutes() {
  return (
    <AuthProvider>
      <AppShell>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="*" element={<HomePage />} />
        </Routes>
      </AppShell>
    </AuthProvider>
  )
}
