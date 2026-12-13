import { lazy, Suspense, useCallback, useEffect, useState, type FC } from 'react';
import type {
  AuthCapabilities,
  CreateProjectInput,
  LumaProject,
  UserProfile
} from '@shared/types';
import { BrandLogo } from './components/BrandLogo';
import { DashboardScreen } from './pages/DashboardScreen';
import { LoginScreen } from './pages/LoginScreen';
import {
  cancelGoogleLogin,
  loginWithGoogle,
  logoutFromApp,
  subscribeToAuthState
} from './services/auth';
import { firebaseProjectId, isFirebaseConfigured } from './services/firebase';
import {
  createUserProject,
  deleteUserProject,
  duplicateUserProject,
  subscribeToUserProjects,
  updateUserProject,
  type ProjectUpdatePatch
} from './services/projects';

const StudioScreen = lazy(async () => {
  const mod = await import('./pages/StudioScreen');
  return { default: mod.StudioScreen };
});

function formatAuthErrorMessage(err: unknown): string | null {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('OAUTH_CANCELLED')) {
    return null;
  }
  if (raw.includes('FIREBASE_NOT_CONFIGURED')) {
    return 'Faltan las claves de Firebase en .env.local para iniciar sesión con Google.';
  }
  if (raw.includes('OAUTH_TIMEOUT')) {
    return 'Se agotó el tiempo esperando la confirmación en el navegador. Inténtalo de nuevo.';
  }
  if (raw.includes('OAUTH_ERROR:access_denied')) {
    return 'Se canceló el acceso con Google.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Cerraste la ventana de Google antes de completar el inicio de sesión.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Activa el proveedor Google en Firebase Console → Authentication → Sign-in method.';
  }
  return `No se pudo iniciar sesión con Google (${raw}).`;
}

export const App: FC = () => {
  const [authResolved, setAuthResolved] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authCapabilities, setAuthCapabilities] = useState<AuthCapabilities>({
    isReady: isFirebaseConfigured,
    authMethod: 'firebase-bridge',
    firebaseProjectId
  });
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [projects, setProjects] = useState<LumaProject[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  useEffect(() => {
    const bridge = window.lumacut;
    if (bridge) {
      void bridge.getAuthCapabilities().then((caps) => {
        setAuthCapabilities((prev) => ({
          isReady: isFirebaseConfigured || caps.isReady,
          authMethod: caps.authMethod,
          firebaseProjectId: caps.firebaseProjectId || prev.firebaseProjectId
        }));
      });
    }

    const unsubscribe = subscribeToAuthState((nextUser) => {
      setUser(nextUser);
      setAuthResolved(true);
      if (!nextUser) {
        setProjects([]);
        setActiveProjectId(null);
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      return undefined;
    }

    setIsLoadingProjects(true);
    setProjectsError(null);

    const unsubscribe = subscribeToUserProjects(
      user,
      (nextProjects) => {
        setProjects(nextProjects);
        setIsLoadingProjects(false);
      },
      (errMessage) => {
        setProjectsError(errMessage);
        setIsLoadingProjects(false);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const profile = await loginWithGoogle();
      setUser(profile);
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleCancelLogin = () => {
    void cancelGoogleLogin();
    setIsSigningIn(false);
    setAuthError(null);
  };

  const handleLogout = async () => {
    setActiveProjectId(null);
    setProjects([]);
    await logoutFromApp();
    setUser(null);
  };

  const handleCreateProject = async (input: CreateProjectInput) => {
    if (!user) {
      return;
    }
    const created = await createUserProject(user, input);
    setActiveProjectId(created.id);
  };

  const handleDuplicateProject = async (project: LumaProject) => {
    if (!user) {
      return;
    }
    await duplicateUserProject(user, project);
  };

  const handleDeleteProject = async (project: LumaProject) => {
    if (!user) {
      return;
    }
    if (activeProjectId === project.id) {
      setActiveProjectId(null);
    }
    await deleteUserProject(user, project.id);
  };

  const handleUpdateProject = useCallback(
    async (projectId: string, patch: ProjectUpdatePatch) => {
      if (!user) {
        return;
      }
      await updateUserProject(user, projectId, patch);
    },
    [user]
  );

  const handleBackToDashboard = useCallback(() => {
    setActiveProjectId(null);
  }, []);

  if (!authResolved) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas text-text-primary">
        <BrandLogo />
        <p className="text-xs text-text-secondary">Preparando tu estudio…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        isAuthReady={isFirebaseConfigured || authCapabilities.isReady}
        isSigningIn={isSigningIn}
        errorMessage={authError}
        onGoogleLogin={handleGoogleLogin}
        onCancelLogin={handleCancelLogin}
      />
    );
  }

  const activeProject =
    projects.find((item) => item.id === activeProjectId) ?? null;

  if (activeProject) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas text-text-primary">
            <BrandLogo />
            <p className="text-xs text-text-secondary">Abriendo proyecto…</p>
          </div>
        }
      >
        <StudioScreen
          user={user}
          project={activeProject}
          onBack={handleBackToDashboard}
          onUpdateProject={handleUpdateProject}
        />
      </Suspense>
    );
  }

  return (
    <DashboardScreen
      user={user}
      projects={projects}
      isLoadingProjects={isLoadingProjects}
      projectsError={projectsError}
      onCreateProject={handleCreateProject}
      onOpenProject={(project) => setActiveProjectId(project.id)}
      onDuplicateProject={handleDuplicateProject}
      onDeleteProject={handleDeleteProject}
      onLogout={handleLogout}
    />
  );
};

export default App;
