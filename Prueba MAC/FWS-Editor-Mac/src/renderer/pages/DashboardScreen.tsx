import { useMemo, useState, type FC } from 'react';
import { Cloud, FolderClock, LogOut, Plus, Search, Sparkles } from 'lucide-react';
import type { AspectRatio } from '@engine/types';
import type { CreateProjectInput, LumaProject, UserProfile } from '@shared/types';
import { BrandLogo } from '../components/BrandLogo';
import { ConfirmDeleteDialog } from '../components/ConfirmDeleteDialog';
import { NewProjectDialog } from '../components/NewProjectDialog';
import { ProjectCard } from '../components/ProjectCard';
import { ToolsInstallerPanel } from '../components/ToolsInstallerPanel';

interface DashboardScreenProps {
  user: UserProfile;
  projects: LumaProject[];
  isLoadingProjects: boolean;
  projectsError: string | null;
  onCreateProject: (input: CreateProjectInput) => Promise<void>;
  onOpenProject: (project: LumaProject) => void;
  onDuplicateProject: (project: LumaProject) => Promise<void>;
  onDeleteProject: (project: LumaProject) => Promise<void>;
  onLogout: () => Promise<void>;
}

type FormatFilter = 'all' | AspectRatio;

function getFirstName(displayName: string): string {
  const first = displayName.trim().split(/\s+/)[0];
  return first || 'Creador';
}

function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || 'FW';
}

export const DashboardScreen: FC<DashboardScreenProps> = ({
  user,
  projects,
  isLoadingProjects,
  projectsError,
  onCreateProject,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onLogout
}) => {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [projectPendingDelete, setProjectPendingDelete] = useState<LumaProject | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);

  const filteredProjects = useMemo(() => {
    const queryText = searchQuery.trim().toLowerCase();
    return projects.filter((project) => {
      if (formatFilter !== 'all' && project.aspectRatio !== formatFilter) {
        return false;
      }
      if (!queryText) {
        return true;
      }
      return (
        project.title.toLowerCase().includes(queryText) ||
        project.presetName.toLowerCase().includes(queryText)
      );
    });
  }, [projects, formatFilter, searchQuery]);

  const handleCreate = async (input: CreateProjectInput) => {
    setIsCreating(true);
    try {
      await onCreateProject(input);
      setDialogOpen(false);
    } finally {
      setIsCreating(false);
    }
  };

  const handleDuplicate = async (project: LumaProject) => {
    setBusyProjectId(project.id);
    try {
      await onDuplicateProject(project);
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleConfirmDelete = async (project: LumaProject) => {
    setIsDeleting(true);
    setBusyProjectId(project.id);
    try {
      await onDeleteProject(project);
      setProjectPendingDelete(null);
    } finally {
      setIsDeleting(false);
      setBusyProjectId(null);
    }
  };

  const firstName = getFirstName(user.displayName);

  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <header className="border-b border-border-subtle bg-surface/65 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <BrandLogo />

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5 rounded-2xl border border-border-subtle bg-canvas/80 py-1.5 pr-3 pl-1.5">
              {user.photoURL && !avatarFailed ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName}
                  onError={() => setAvatarFailed(true)}
                  className="h-8 w-8 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-violet text-xs font-bold text-text-primary">
                  {getInitials(user.displayName)}
                </div>
              )}

              <div className="flex flex-col leading-tight">
                <span className="text-xs font-semibold text-text-primary">
                  Hola, {firstName}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-text-secondary">
                  <Cloud className="h-3 w-3 text-brand-lavender" aria-hidden="true" />
                  Cloud Firestore
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void onLogout()}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-border-subtle bg-surface text-text-secondary transition-colors hover:border-brand-lavender/45 hover:text-text-primary"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              className="inline-flex items-center gap-2 rounded-2xl bg-accent-amber px-4 py-2.5 text-sm font-bold text-canvas transition-colors hover:bg-accent-amber-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nuevo Video
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-7 px-6 py-8">
        <ToolsInstallerPanel />

        <section className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
              Tus Proyectos
            </h1>
            <p className="text-sm text-text-secondary">
              Retoma cualquier video exactamente donde lo dejaste o empieza uno nuevo en segundos.
            </p>
          </div>

          {projects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar proyecto…"
                  aria-label="Buscar proyecto"
                  className="w-48 rounded-xl border border-border-subtle bg-surface py-2 pr-3 pl-8 text-xs text-text-primary placeholder:text-text-secondary/70"
                />
              </div>

              <div
                role="group"
                aria-label="Filtrar por formato"
                className="inline-flex rounded-xl border border-border-subtle bg-surface p-1"
              >
                {(['all', '9:16', '16:9'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setFormatFilter(option)}
                    aria-pressed={formatFilter === option}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                      formatFilter === option
                        ? 'bg-brand-violet text-text-primary'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {option === 'all' ? 'Todos' : option}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {projectsError && (
          <div
            role="alert"
            className="rounded-2xl border border-brand-lavender/35 bg-surface px-5 py-4 text-sm text-text-primary"
          >
            {projectsError}
          </div>
        )}

        {isLoadingProjects ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((item) => (
              <div
                key={item}
                className="h-72 animate-pulse rounded-2xl border border-border-subtle bg-surface/70"
              />
            ))}
          </div>
        ) : filteredProjects.length === 0 ? (
          <section className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border-subtle bg-surface/50 px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-lavender/30 bg-surface-elevated text-brand-lavender">
              {projects.length === 0 ? (
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              ) : (
                <FolderClock className="h-5 w-5" aria-hidden="true" />
              )}
            </div>

            <div className="flex max-w-md flex-col gap-1.5">
              <h2 className="text-lg font-semibold text-text-primary">
                {projects.length === 0
                  ? 'Aún no tienes videos en tu historial'
                  : 'No hay proyectos con ese filtro'}
              </h2>
              <p className="text-sm text-text-secondary">
                {projects.length === 0
                  ? 'Crea tu primer proyecto para elegir formato 9:16 o 16:9 y probar nuestros 4 presets virales.'
                  : 'Prueba limpiando la búsqueda o seleccionando Todos los formatos.'}
              </p>
            </div>

            {projects.length === 0 && (
              <button
                type="button"
                onClick={() => setDialogOpen(true)}
                className="mt-2 inline-flex items-center gap-2 rounded-2xl bg-accent-amber px-5 py-3 text-sm font-bold text-canvas transition-colors hover:bg-accent-amber-hover"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo Video
              </button>
            )}
          </section>
        ) : (
          <section
            aria-label="Lista de proyectos"
            className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
          >
            {filteredProjects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onOpen={onOpenProject}
                onDuplicate={(p) => void handleDuplicate(p)}
                onDelete={(p) => setProjectPendingDelete(p)}
                busyId={busyProjectId}
              />
            ))}
          </section>
        )}
      </main>

      <NewProjectDialog
        open={dialogOpen}
        isSubmitting={isCreating}
        onClose={() => setDialogOpen(false)}
        onCreate={handleCreate}
      />

      <ConfirmDeleteDialog
        project={projectPendingDelete}
        isDeleting={isDeleting}
        onClose={() => {
          if (!isDeleting) {
            setProjectPendingDelete(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
